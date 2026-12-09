import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { EventInputSchema, type PlanResult, type TraceEvent } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { TODAY } from "../support/fixtures";

const PRINT = process.env.SAMPLES_PRINT === "1";

/** What happened to a sample, in one line: review verdicts per round, the day run's verdicts and what was left open. */
function outcome(result: PlanResult, trace: TraceEvent[]) {
  const verdicts = trace.flatMap((e) => (e.t === "verdict" ? [`${e.verdict.itemId}:${e.verdict.outcome}`] : []));
  const returned = trace.flatMap((e) =>
    e.t === "verdict" && e.verdict.outcome !== "approved"
      ? e.verdict.issues.filter((i) => i.severity === "blocker").map((i) => `${e.verdict.itemId} ${e.verdict.outcome}: ${i.checkId}`)
      : [],
  );
  return {
    verdicts,
    returned,
    day: result.dayRun.verdicts.map((v) => v.outcome),
    dayIncidents: result.dayRun.first.incidents.map((i) => `${i.severity} ${i.kind}`),
    escalations: result.escalations.map((e) => e.question),
    health: result.health,
  };
}

describe("one-click samples", () => {
  it("each is a plausible brief, and together they show different honest outcomes", async () => {
    const outcomes: Record<string, ReturnType<typeof outcome>> = {};
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result, trace } = await runToResult(input, { today: TODAY });
      outcomes[s.id] = outcome(result, trace);
      if (PRINT) console.log(s.id, JSON.stringify(outcomes[s.id], null, 1));
    }
    // A sound brief goes through review untouched.
    expect(outcomes.wedding.returned).toEqual([]);
    // Thin money per guest: the usual split is sent back for food, and the revision passes.
    expect(outcomes.birthday.returned).toEqual(["budget sent_back: budget.cateringFloor"]);
    expect(outcomes.birthday.verdicts.filter((v) => v.startsWith("budget"))).toEqual(["budget:sent_back", "budget:approved"]);
    // Too many people for the money: only the user can settle it.
    expect(outcomes.meetup.returned).toEqual(["budget escalated: budget.essentials"]);
    expect(outcomes.meetup.escalations).toContain("The money does not stretch to this guest list");
    // At least one sample's day holds as planned, and at least one breaks and is fixed or handed over.
    const days = Object.values(outcomes).map((o) => o.day);
    expect(days.some((d) => d.length === 1 && d[0] === "approved")).toBe(true);
    expect(days.some((d) => d[0] !== "approved")).toBe(true);
  });
});
