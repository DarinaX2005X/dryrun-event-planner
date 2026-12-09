import { describe, expect, it } from "vitest";
import { allocate, roundExact } from "@/lib/tools/allocator";
import { addDays, daysBetween, formatDay, fromMinutes, toMinutes } from "@/lib/tools/dates";
import { scheduleTasks } from "@/lib/tools/checklistBuilder";
import { buildSchedule } from "@/lib/tools/scheduleBuilder";

const why = { agent: "workhorse" as const, reason: "test" };

describe("date tool", () => {
  it("does whole-day arithmetic across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2026-12-09", "2027-01-20")).toBe(42);
    expect(daysBetween("2027-01-20", "2026-12-09")).toBe(-42);
    expect(formatDay("2027-01-20")).toBe("Wed 20 Jan 2027");
  });
  it("converts clock times and clamps to one day", () => {
    expect(toMinutes("18:30")).toBe(1110);
    expect(fromMinutes(1110)).toBe("18:30");
    expect(fromMinutes(-20)).toBe("00:00");
    expect(fromMinutes(2000)).toBe("23:59");
  });
});

describe("budget allocator", () => {
  it("always adds up to the total exactly", () => {
    for (const total of [101, 999, 12345, 777777]) {
      const { amounts } = allocate({ total, weights: { venue: 33.3, catering: 33.3, decor: 33.3, contingency: 7 } });
      expect(Object.values(amounts).reduce((s, v) => s + (v ?? 0), 0)).toBe(total);
    }
  });
  it("meets floors first and respects caps", () => {
    const { amounts, feasible } = allocate({
      total: 10000,
      weights: { venue: 60, catering: 30, contingency: 10 },
      floors: { catering: 4000 },
      caps: { venue: 0.45, catering: 0.55, contingency: 0.2 },
    });
    expect(feasible).toBe(true);
    expect(amounts.catering).toBeGreaterThanOrEqual(4000);
    expect(amounts.venue).toBeLessThanOrEqual(4500);
    expect((amounts.venue ?? 0) + (amounts.catering ?? 0) + (amounts.contingency ?? 0)).toBe(10000);
  });
  it("reports a shortfall when floors exceed the total", () => {
    const r = allocate({ total: 1000, weights: { catering: 1 }, floors: { catering: 800, venue: 400 } });
    expect(r.feasible).toBe(false);
    expect(r.shortfall).toBe(200);
    expect((r.amounts.catering ?? 0) + (r.amounts.venue ?? 0)).toBe(1000);
  });
  it("rounds with the largest remainder", () => {
    expect(roundExact({ venue: 33.4, catering: 33.3, decor: 33.3 }, 100)).toEqual({ venue: 34, catering: 33, decor: 33 });
  });
});

describe("lead-time calculator", () => {
  const specs = [
    { title: "Book venue", category: "venue" as const, lead: 150, owner: "Host", why },
    { title: "Send invites", category: "stationery" as const, lead: 60, owner: "Host", why },
    { title: "Confirm vendors", category: "general" as const, lead: 4, owner: "Host", why },
  ];
  it("keeps textbook lead times when there is time", () => {
    const tasks = scheduleTasks(specs, "2027-12-01", "2026-12-09");
    expect(tasks.find((t) => t.title === "Book venue")?.due).toBe(addDays("2027-12-01", -150));
    expect(tasks.every((t) => !t.rush)).toBe(true);
  });
  it("compresses into the days left, never in the past or on the event day, keeping the order", () => {
    const tasks = scheduleTasks(specs, "2026-12-19", "2026-12-09");
    for (const t of tasks) {
      expect(t.due >= "2026-12-09").toBe(true);
      expect(t.due < "2026-12-19").toBe(true);
    }
    expect(tasks[0].title).toBe("Book venue");
    expect(tasks.find((t) => t.title === "Book venue")?.rush).toBe(true);
    expect(tasks.find((t) => t.title === "Confirm vendors")?.rush).toBe(false);
  });
});

describe("schedule builder", () => {
  it("lays blocks end to end with setup before and wrap after", () => {
    const { blocks, compressed } = buildSchedule(
      [
        { title: "Arrive", minutes: 30, owner: "Host", kind: "guests", why },
        { title: "Dinner", minutes: 90, owner: "Caterer", kind: "meal", why },
      ],
      "18:00",
      { minutes: 60, owner: "Helper", why },
      { minutes: 45, owner: "Helper", why },
    );
    expect(compressed).toBe(false);
    expect(blocks.map((b) => `${b.start}-${b.end}`)).toEqual(["17:00-18:00", "18:00-18:30", "18:30-20:00", "20:00-20:45"]);
  });
  it("shortens the program to finish before midnight", () => {
    const { blocks, compressed } = buildSchedule(
      [{ title: "Party", minutes: 400, owner: "DJ", kind: "program", why }],
      "20:00",
      { minutes: 60, owner: "H", why },
      { minutes: 45, owner: "H", why },
    );
    expect(compressed).toBe(true);
    expect(toMinutes(blocks[blocks.length - 1].end)).toBeLessThanOrEqual(23 * 60 + 55);
  });
});
