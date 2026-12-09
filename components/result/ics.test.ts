import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { EventInputSchema } from "@/lib/domain";
import { toIcs } from "@/lib/export";
import { addDays } from "@/lib/tools/dates";
import { parseIcs } from "./ics";

const today = "2026-12-09";

describe("calendar export reads back with the same dates", () => {
  it("keeps the event day, its hours and every checklist deadline", async () => {
    const input = EventInputSchema.parse({
      eventType: "wedding",
      title: "Priya and Sam's wedding, part 2; garden",
      date: addDays(today, 42),
      startTime: "16:00",
      budget: 24000,
      currency: "USD",
      guests: 150,
      city: "Austin",
      constraints: { dietary: true, kids: true },
    });
    const { result } = await runToResult(input, { today });
    const events = parseIcs(toIcs(result, "2026-12-09T10:00:00.000Z"));

    const day = events[0];
    const blocks = result.schedule.blocks;
    const first = blocks.find((b) => b.kind !== "weather" && b.kind !== "setup") ?? blocks[0];
    expect(day.allDay).toBe(false);
    expect(day.summary).toBe(input.title);
    expect(day.start).toBe(`${input.date}T${first.start}`);
    expect(day.end).toBe(`${input.date}T${blocks[blocks.length - 1].end}`);

    const tasks = events.slice(1);
    expect(tasks).toHaveLength(result.checklist.tasks.length);
    result.checklist.tasks.forEach((t, i) => {
      expect(tasks[i].allDay).toBe(true);
      expect(tasks[i].start).toBe(t.due);
      expect(tasks[i].end).toBe(addDays(t.due, 1));
      expect(tasks[i].summary).toBe(`${t.title} (${t.owner})`);
      expect(t.due >= today && t.due <= input.date).toBe(true);
    });
    expect(new Set(events.map((e) => e.uid)).size).toBe(events.length);
  });
});
