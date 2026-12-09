import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { affectedItems } from "@/lib/agents/mastermind";
import { applyCurveball } from "@/lib/curveballs";
import { EventInputSchema, type PlanResult } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { TODAY } from "../support/fixtures";

const PRINT = process.env.SAMPLES_PRINT === "1";

/** Takes one option of a decision card the way the screen does: the same request `changeRequest` builds, handled like `planHandler`. */
async function choose(result: PlanResult, label: string, patch: Extract<Parameters<typeof applyCurveball>[1], { kind: "decision" }>["patch"]) {
  const ball = { kind: "decision" as const, label, patch };
  const applied = applyCurveball(result.input, ball, TODAY);
  return runToResult(applied.input, {
    today: TODAY,
    previous: { budget: result.budget, schedule: result.schedule, checklist: result.checklist },
    dirty: affectedItems(ball),
    changeNote: applied.note,
  });
}

describe("needs your decision", () => {
  it("every option of every card on every sample settles the question it asks", async () => {
    let options = 0;
    for (const s of SAMPLES) {
      const { result } = await runToResult(EventInputSchema.parse(s.build(TODAY)), { today: TODAY });
      for (const card of result.escalations) {
        for (const opt of card.options) {
          options++;
          const { result: after } = await choose(result, opt.label, opt.patch);
          if (PRINT)
            console.log(
              s.id,
              card.question,
              "→",
              opt.label,
              "→",
              after.escalations.map((e) => e.question),
            );
          expect(
            after.escalations.map((e) => e.question),
            `${s.id}: "${opt.label}"`,
          ).not.toContain(card.question);
        }
      }
    }
    // The meetup sample alone asks for money, so the test never passes on an empty set of cards.
    expect(options).toBeGreaterThanOrEqual(3);
  });

  it("raising the meetup budget pays for food, the venue and the day's staff", async () => {
    const meetup = SAMPLES.find((s) => s.id === "meetup")!;
    const { result } = await runToResult(EventInputSchema.parse(meetup.build(TODAY)), { today: TODAY });
    const money = result.escalations.find((e) => e.itemId === "budget")!;
    const raise = money.options.find((o) => o.patch.budget !== undefined)!;
    const { result: after } = await choose(result, raise.label, raise.patch);

    expect(after.input.budget).toBe(raise.patch.budget);
    expect(after.openIssues.filter((i) => i.severity === "blocker")).toEqual([]);
    expect(after.dayRun.final.checks.find((c) => c.id === "staffCost")?.status ?? "ok").toBe("ok");
    const staffLine = after.budget.lines.find((l) => l.category === "staffing");
    expect(staffLine?.amount ?? 0).toBeGreaterThan(0);
  });
});
