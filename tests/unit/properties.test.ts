import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { CURRENCIES, EVENT_TYPES } from "@/lib/domain";
import { addDays } from "@/lib/tools/dates";
import { toMinutes } from "@/lib/tools/dates";
import { USER_LEVEL_CHECKS } from "@/lib/checks";
import { TODAY, brief } from "../support/fixtures";
import { CURVEBALL_MENU, applyCurveball } from "@/lib/curveballs";
import { affectedItems } from "@/lib/agents/mastermind";

/** Small deterministic PRNG so the property run is reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

describe("properties over 150 random briefs", () => {
  it("every plan adds up, stays in time and only leaves user-level blockers", async () => {
    const r = rng(42);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 150; i++) {
      const input = brief({
        eventType: pick(EVENT_TYPES),
        currency: pick(CURRENCIES),
        date: addDays(TODAY, 1 + Math.floor(r() * 400)),
        startTime: `${String(8 + Math.floor(r() * 13)).padStart(2, "0")}:${pick(["00", "15", "30", "45"])}`,
        budget: 100 + Math.floor(r() * 200_000),
        guests: 2 + Math.floor(r() * 600),
        constraints: { dietary: r() > 0.5, accessibility: r() > 0.5, kids: r() > 0.5, outdoor: r() > 0.5 },
      });
      const { result } = await runToResult(input, { today: TODAY });
      const ctx = `brief #${i}: ${JSON.stringify(input)}`;

      expect(
        result.budget.lines.reduce((s, l) => s + l.amount, 0),
        ctx,
      ).toBe(input.budget);
      expect(
        result.budget.lines.every((l) => Number.isInteger(l.amount) && l.amount >= 0),
        ctx,
      ).toBe(true);
      for (const t of result.checklist.tasks) {
        expect(t.due >= TODAY && t.due < input.date, ctx).toBe(true);
      }
      const seq = result.schedule.blocks.filter((b) => b.kind !== "kids");
      for (let k = 1; k < seq.length; k++) expect(toMinutes(seq[k].start), ctx).toBeGreaterThanOrEqual(toMinutes(seq[k - 1].end));
      const agentBlockers = result.openIssues.filter((x) => x.severity === "blocker" && !USER_LEVEL_CHECKS.has(x.checkId));
      expect(agentBlockers, ctx).toEqual([]);
      expect(result.rounds, ctx).toBeLessThanOrEqual(3);
    }
  });

  it("every curveball keeps the plan consistent", async () => {
    const r = rng(7);
    for (let i = 0; i < 40; i++) {
      const input = brief({
        eventType: EVENT_TYPES[i % EVENT_TYPES.length],
        date: addDays(TODAY, 3 + Math.floor(r() * 200)),
        budget: 2000 + Math.floor(r() * 80_000),
        guests: 10 + Math.floor(r() * 300),
      });
      const base = await runToResult(input, { today: TODAY });
      const { ball } = CURVEBALL_MENU[i % CURVEBALL_MENU.length];
      const next = applyCurveball(input, ball, TODAY);
      const { result } = await runToResult(next.input, { today: TODAY, previous: base.result, dirty: affectedItems(ball), changeNote: next.note });
      expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(next.input.budget);
      for (const t of result.checklist.tasks) expect(t.due >= TODAY && t.due < next.input.date).toBe(true);
      expect(result.openIssues.filter((x) => x.severity === "blocker" && !USER_LEVEL_CHECKS.has(x.checkId))).toEqual([]);
    }
  });
});
