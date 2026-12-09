import { describe, expect, it } from "vitest";
import { dropRepeats, runToResult } from "@/lib/agents/orchestrator";
import { basicStaffing, fixDay, judgeDay, mainMeal, mealMinutes, simulateDay } from "@/lib/dayrun";
import { SAMPLES } from "@/lib/samples";
import { EventInputSchema } from "@/lib/domain";
import { toMinutes } from "@/lib/tools/dates";
import { brief, TODAY } from "../support/fixtures";

const PRINT = process.env.DAYRUN_PRINT === "1";

describe("run the day", () => {
  it("finds where an ordinary wedding breaks and fixes it", async () => {
    const { result, trace } = await runToResult(brief({ guests: 80, budget: 30000 }), { today: TODAY });
    const { first, final, verdicts } = result.dayRun;
    if (PRINT)
      console.log(
        JSON.stringify(
          {
            first: { m: first.metrics, i: first.incidents, s: first.staffing },
            final: { m: final.metrics, i: final.incidents, s: final.staffing },
            v: verdicts.map((v) => v.outcome),
            log: trace.filter((e) => e.t === "log").map((e) => (e as { text: string }).text),
          },
          null,
          1,
        ),
      );

    // The venue's basic package really breaks: a 30-minute bar line at arrival and a dinner that cannot fit.
    expect(first.round).toBe(1);
    expect(first.staffing.bartenders).toBe(1);
    expect(first.incidents.map((i) => i.kind)).toEqual(expect.arrayContaining(["bar", "meal", "overtime"]));
    expect(first.metrics.peakBarWait).toBeGreaterThan(15);
    expect(verdicts[0].outcome).toBe("sent_back");

    // After the fixer the day holds: staff from the queue model, meal fits, venue end unchanged.
    expect(verdicts[verdicts.length - 1].outcome).toBe("approved");
    expect(final.metrics.peakBarWait).toBeLessThanOrEqual(10);
    expect(final.metrics.mealNeeded).toBeLessThanOrEqual(final.metrics.mealPlanned);
    expect(final.metrics.overtimeMinutes).toBe(0);
    expect(final.metrics.plannedFinish).toBe(first.metrics.plannedFinish);
    expect(final.staffing.bartenders).toBeGreaterThan(1);
    expect(result.schedule.staffing).toEqual(final.staffing);
    // The extra bartender becomes a booking with a real date before the event.
    const staffTask = result.checklist.tasks.find((t) => t.category === "staffing");
    expect(staffTask?.title).toMatch(/Book \d+ bartenders/);
    expect(staffTask!.due < result.input.date && staffTask!.due >= TODAY).toBe(true);

    // The stream tells the story in order: dayrun → dayverdict (sent back) → fixer log → dayrun → dayverdict (approved) → result.
    const kinds = trace.map((e) => e.t).filter((t) => t === "dayrun" || t === "dayverdict" || t === "result");
    expect(kinds.slice(0, 2)).toEqual(["dayrun", "dayverdict"]);
    expect(kinds[kinds.length - 1]).toBe("result");
    expect(trace.some((e) => e.t === "log" && e.tool === "Day-run fixer")).toBe(true);
  });

  it("is deterministic: same plan, same day", () => {
    const input = brief({ guests: 150 });
    return Promise.all([runToResult(input, { today: TODAY }), runToResult(input, { today: TODAY })]).then(([a, b]) => {
      expect(a.result.dayRun).toEqual(b.result.dayRun);
    });
  });

  it("checks in a big conference at the door and opens enough stations", async () => {
    const { result } = await runToResult(brief({ eventType: "conference", guests: 300, budget: 90000, startTime: "09:00" }), { today: TODAY });
    const { first, final } = result.dayRun;
    expect(first.incidents.some((i) => i.kind === "checkin" && i.severity === "blocker")).toBe(true);
    expect(final.staffing.checkin).toBeGreaterThan(1);
    expect(final.metrics.peakCheckinWait).toBeLessThanOrEqual(5);
  });

  it("every sample scenario ends with a day that holds, and the plan still passes its own checks", async () => {
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result } = await runToResult(input, { today: TODAY });
      const last = result.dayRun.verdicts[result.dayRun.verdicts.length - 1];
      expect(last.outcome, `${s.id}: ${last.issues.map((i) => i.title).join("; ")}`).toBe("approved");
      const blocks = result.schedule.blocks.filter((b) => b.kind !== "kids" && b.kind !== "weather");
      for (const b of blocks) expect(toMinutes(b.end)).toBeGreaterThan(toMinutes(b.start));
      expect(result.openIssues.filter((i) => i.checkId.startsWith("schedule.") && i.severity === "blocker")).toEqual([]);
    }
  });

  it("evidence carries the numbers that prove the break", () => {
    const input = brief({ guests: 120 });
    const schedule = {
      kind: "schedule" as const,
      blocks: [
        {
          id: "setup",
          start: "14:00",
          end: "16:00",
          title: "Setup",
          owner: "Co-host",
          note: "",
          kind: "setup" as const,
          why: { agent: "workhorse" as const, reason: "" },
        },
        {
          id: "b1",
          start: "16:00",
          end: "16:30",
          title: "Guests arrive",
          owner: "Ushers",
          note: "",
          kind: "guests" as const,
          why: { agent: "workhorse" as const, reason: "" },
        },
        {
          id: "b2",
          start: "16:30",
          end: "18:00",
          title: "Dinner",
          owner: "Caterer",
          note: "",
          kind: "meal" as const,
          why: { agent: "workhorse" as const, reason: "" },
        },
        {
          id: "wrap",
          start: "18:00",
          end: "18:45",
          title: "Wrap-up",
          owner: "Co-host",
          note: "",
          kind: "wrap" as const,
          why: { agent: "workhorse" as const, reason: "" },
        },
      ],
    };
    const run = simulateDay(input, schedule, undefined);
    const bar = run.incidents.find((i) => i.kind === "bar");
    expect(bar?.evidence).toMatch(/\d+ guests are on site/);
    expect(bar?.evidence).toMatch(/60 drinks an hour/);
    const meal = run.incidents.find((i) => i.kind === "meal");
    expect(meal?.evidence).toContain(`${mealMinutes(120, basicStaffing(input)).total} minutes`);
    expect(judgeDay(run).outcome).toBe("sent_back");

    const fixed = fixDay(input, schedule, run);
    expect(fixed.changes.join(" ")).toMatch(/Bartenders 1 → \d/);
    const again = simulateDay(input, fixed.schedule, undefined, { round: 2 });
    expect(again.incidents.filter((i) => i.severity === "blocker")).toEqual([]);
  });

  it("times the real meal, not a cocktail hour tagged as a meal (seen in a live run)", () => {
    const why = { agent: "workhorse" as const, reason: "" };
    const blocks = [
      { id: "setup", start: "14:00", end: "16:00", title: "Setup", owner: "Co-host", note: "", kind: "setup" as const, why },
      { id: "b1", start: "16:00", end: "17:00", title: "Cocktail hour and room flip", owner: "Caterer", note: "", kind: "meal" as const, why },
      { id: "b2", start: "17:00", end: "18:30", title: "Dinner", owner: "Caterer", note: "", kind: "meal" as const, why },
      { id: "wrap", start: "18:30", end: "19:15", title: "Wrap-up", owner: "Co-host", note: "", kind: "wrap" as const, why },
    ];
    expect(mainMeal(blocks)?.id).toBe("b2");
    const run = simulateDay(brief({ guests: 80 }), { kind: "schedule", blocks }, undefined);
    expect(run.metrics.mealPlanned).toBe(90);
  });

  it("drops a model remark that only repeats a simulator incident", async () => {
    const { result } = await runToResult(brief({ guests: 80, budget: 30000 }), { today: TODAY });
    const remark = (title: string) => ({
      checkId: "llm.day.1",
      itemId: "schedule" as const,
      severity: "warning" as const,
      title,
      evidence: "",
      fix: "",
      source: "llm" as const,
    });
    const kept = dropRepeats(
      [remark("Single bartender overwhelmed at arrival"), remark("Nobody guides guests from the garden to the hall")],
      result.dayRun.first,
    );
    expect(kept.map((r) => r.title)).toEqual(["Nobody guides guests from the garden to the hall"]);
  });

  it("a curveball that adds guests re-runs the day on the carried-over staff", async () => {
    const input = brief({ guests: 80, budget: 30000 });
    const { result } = await runToResult(input, { today: TODAY });
    const bigger = { ...input, guests: 140, budget: 52000 };
    const { result: again } = await runToResult(bigger, {
      today: TODAY,
      previous: { budget: result.budget, schedule: result.schedule, checklist: result.checklist },
      dirty: ["budget", "checklist"],
      changeNote: "60 more guests.",
    });
    expect(again.dayRun.first.staffing).toEqual(result.schedule.staffing);
    expect(again.dayRun.final.staffing.bartenders).toBeGreaterThanOrEqual(result.schedule.staffing!.bartenders);
    expect(again.dayRun.verdicts[again.dayRun.verdicts.length - 1].outcome).toBe("approved");
  });
});
