import { describe, expect, it } from "vitest";
import { acceptDayProposal, dropRepeats, runToResult } from "@/lib/agents/orchestrator";
import { fixDay, judgeDay, mainMeal, mealMinutes, planDay, proposeStaffing, simulateDay } from "@/lib/dayrun";
import { SAMPLES } from "@/lib/samples";
import { EventInputSchema, type ScheduleDraft } from "@/lib/domain";
import { USER_LEVEL_CHECKS } from "@/lib/checks";
import { toMinutes } from "@/lib/tools/dates";
import { brief, TODAY } from "../support/fixtures";

const why = { agent: "workhorse" as const, reason: "" };
const block = (id: string, start: string, end: string, title: string, kind: ScheduleDraft["blocks"][number]["kind"]) => ({
  id,
  start,
  end,
  title,
  owner: "Co-host",
  note: "",
  kind,
  why,
});
const dinnerDay: ScheduleDraft = {
  kind: "schedule",
  blocks: [
    block("setup", "14:00", "16:00", "Setup", "setup"),
    block("b1", "16:00", "16:30", "Guests arrive", "guests"),
    block("b2", "16:30", "18:00", "Dinner", "meal"),
    block("wrap", "18:00", "18:45", "Wrap-up", "wrap"),
  ],
};

describe("run the day", () => {
  it("an ordinary wedding booked by the usual ratios holds, and the run says what it checked", async () => {
    const { result, trace } = await runToResult(brief({ guests: 80, budget: 30000 }), { today: TODAY });
    const { first, final, verdicts } = result.dayRun;
    // Workhorse books staff from the plan before the run: 2 bartenders for 80 guests (1 per 50), 8 servers for plated (1 per 10).
    expect(first.staffing.bartenders).toBe(2);
    expect(first.staffing.servers).toBeGreaterThanOrEqual(8);
    expect(trace.some((e) => e.t === "log" && e.tool === "Staffing planner")).toBe(true);
    expect(first.incidents.filter((i) => i.severity === "blocker")).toEqual([]);
    expect(verdicts[0].outcome).toBe("approved");
    expect(final).toEqual(first);
    // Every applied check is listed with a norm and where it comes from.
    expect(first.checks.map((c) => c.id)).toEqual(expect.arrayContaining(["setup", "bar", "meal", "overtime", "crew"]));
    for (const c of first.checks) expect(c.source).not.toBe("");
    expect(first.norms.length).toBeGreaterThan(0);
    // The staff is a booking with a real date before the event.
    const staffTask = result.checklist.tasks.find((t) => t.category === "staffing");
    expect(staffTask?.title).toMatch(/Book 2 bartenders/);
    expect(staffTask!.due < result.input.date && staffTask!.due >= TODAY).toBe(true);
    // Stream order: staffing log → draft → "Running the day" → dayrun → dayverdict → … → result.
    const kinds = trace.map((e) => e.t).filter((t) => t === "dayrun" || t === "dayverdict" || t === "result");
    expect(kinds).toEqual(["dayrun", "dayverdict", "result"]);
  });

  it("is deterministic: same plan, same day", async () => {
    const input = brief({ guests: 150 });
    const [a, b] = await Promise.all([runToResult(input, { today: TODAY }), runToResult(input, { today: TODAY })]);
    expect(a.result.dayRun).toEqual(b.result.dayRun);
  });

  it("an understaffed dinner breaks at the bar and at the meal, with the numbers, and the fixer repairs it", () => {
    const input = brief({ guests: 120 });
    const thin: ScheduleDraft = { ...dinnerDay, staffing: { ...proposeStaffing(input, dinnerDay), bartenders: 1, servers: 4 } };
    const run = simulateDay(input, thin, undefined);
    const bar = run.incidents.find((i) => i.kind === "bar");
    expect(bar?.evidence).toMatch(/\d+ guests are on site/);
    expect(bar?.evidence).toMatch(/60 drinks an hour/);
    const meal = run.incidents.find((i) => i.kind === "meal");
    expect(meal?.evidence).toContain(`${mealMinutes(120, run.staffing).total} minutes`);
    expect(judgeDay(run).outcome).toBe("sent_back");

    const fixed = fixDay(input, thin, run);
    expect(fixed.changes.join(" ")).toMatch(/Bartenders 1 → \d/);
    expect(fixed.changes.join(" ")).toMatch(/Servers 4 → \d/);
    const again = simulateDay(input, fixed.schedule, undefined, { round: 2 });
    expect(again.incidents.filter((i) => i.severity === "blocker")).toEqual([]);
    expect(again.metrics.plannedFinish).toBe(run.metrics.plannedFinish);
  });

  it("times the real meal, not a cocktail hour tagged as a meal (seen in a live run)", () => {
    const blocks = [
      block("setup", "14:00", "16:00", "Setup", "setup"),
      block("b1", "16:00", "17:00", "Cocktail hour and room flip", "meal"),
      block("b2", "17:00", "18:30", "Dinner", "meal"),
      block("wrap", "18:30", "19:15", "Wrap-up", "wrap"),
    ];
    expect(mainMeal(blocks)?.id).toBe("b2");
    const run = simulateDay(brief({ guests: 80 }), { kind: "schedule", blocks }, undefined);
    expect(run.metrics.mealPlanned).toBe(90);
  });

  it("drops a model remark that only repeats a simulator incident", () => {
    const input = brief({ guests: 120 });
    const run = simulateDay(input, { ...dinnerDay, staffing: { ...proposeStaffing(input, dinnerDay), bartenders: 1 } }, undefined);
    const remark = (title: string) => ({
      checkId: "llm.day.1",
      itemId: "schedule" as const,
      severity: "warning" as const,
      title,
      evidence: "",
      fix: "",
      source: "llm" as const,
    });
    const kept = dropRepeats([remark("Single bartender overwhelmed at arrival"), remark("Nobody guides guests from the garden to the hall")], run);
    expect(kept.map((r) => r.title)).toEqual(["Nobody guides guests from the garden to the hall"]);
  });

  it("adding guests to a booked plan really breaks the carried-over staff, and the fixer re-sizes it", async () => {
    const input = brief({ guests: 80, budget: 30000 });
    const { result } = await runToResult(input, { today: TODAY });
    const bigger = { ...input, guests: 220, budget: 80000 };
    const { result: again } = await runToResult(bigger, {
      today: TODAY,
      previous: { budget: result.budget, schedule: result.schedule, checklist: result.checklist },
      dirty: ["budget", "checklist"],
      changeNote: "140 more guests.",
    });
    expect(again.dayRun.first.staffing).toEqual(result.schedule.staffing);
    expect(again.dayRun.first.incidents.some((i) => i.kind === "bar" || i.kind === "meal")).toBe(true);
    expect(again.dayRun.final.staffing.bartenders).toBeGreaterThan(result.schedule.staffing!.bartenders);
    expect(again.dayRun.verdicts.at(-1)?.outcome).toBe("approved");
    expect(again.dayRun.final.metrics.plannedFinish).toBe(again.dayRun.first.metrics.plannedFinish);
  });

  it("every sample scenario ends with no blocker the agents could fix", async () => {
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result } = await runToResult(input, { today: TODAY });
      const last = result.dayRun.verdicts.at(-1)!;
      expect(last.outcome, `${s.id}: ${last.issues.map((i) => i.title).join("; ")}`).not.toBe("sent_back");
      expect(last.issues.filter((i) => i.severity === "blocker" && !USER_LEVEL_CHECKS.has(i.checkId))).toEqual([]);
      for (const b of result.schedule.blocks) expect(toMinutes(b.end)).toBeGreaterThan(toMinutes(b.start));
    }
  });

  it("a model's day proposal is clamped to whole, sane counts", () => {
    const input = brief({ guests: 100 });
    const planned = planDay(input, dinnerDay);
    const out = acceptDayProposal(planned, { staffing: { bartenders: -3, servers: 2.6 }, logistics: { parking: 1e9 } }, input.guests);
    expect(out.staffing!.bartenders).toBe(1);
    expect(out.staffing!.servers).toBe(3);
    expect(out.logistics!.parking).toBe(400);
    expect(out.staffing!.checkin).toBe(planned.staffing!.checkin);
  });
});
