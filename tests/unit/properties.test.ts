import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { CURRENCIES, EVENT_TYPES, type DayIncidentKind, type EventInput, type ScheduleDraft } from "@/lib/domain";
import { addDays, fromMinutes, toMinutes } from "@/lib/tools/dates";
import { fixDay, planDay, simulateDay, USER_LEVEL_DAY_KINDS } from "@/lib/dayrun";
import { USER_LEVEL_CHECKS } from "@/lib/checks";
import { TODAY, brief } from "../support/fixtures";
import { CURVEBALL_MENU, applyCurveball } from "@/lib/curveballs";
import { affectedItems } from "@/lib/agents/mastermind";
import { buildContext } from "@/lib/context";
import { PROFILES } from "@/lib/profiles";

/** Small deterministic PRNG so the property run is reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

describe("run the day: properties", () => {
  const plannedDay = async (input: EventInput) => {
    const { result } = await runToResult(input, { today: TODAY });
    // The plan as Workhorse first booked it for the day (before any fix), with staff and logistics.
    return { result, schedule: planDay(input, { ...result.schedule, staffing: result.dayRun.first.staffing, logistics: result.dayRun.first.logistics }) };
  };

  it("never throws, stays deterministic and only leaves user-level blockers on random reasonable briefs", async () => {
    const r = rng(2026);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 60; i++) {
      const guests = 10 + Math.floor(r() * 991);
      const input = brief({
        eventType: pick(EVENT_TYPES),
        currency: pick(CURRENCIES),
        date: addDays(TODAY, 7 + Math.floor(r() * 300)),
        startTime: `${String(9 + Math.floor(r() * 10)).padStart(2, "0")}:${pick(["00", "30"])}`,
        budget: guests * (20 + Math.floor(r() * 300)),
        guests,
        constraints: { dietary: r() > 0.6, accessibility: r() > 0.7, kids: r() > 0.7, outdoor: r() > 0.7 },
      });
      const ctx = JSON.stringify(input);
      const { result } = await runToResult(input, { today: TODAY });
      const again = simulateDay(input, result.schedule, result.budget, { round: result.dayRun.final.round });
      expect(again, ctx).toEqual(result.dayRun.final);
      expect(result.dayRun.verdicts.at(-1)?.outcome, ctx).not.toBe("sent_back");
      const stuck = result.dayRun.final.incidents.filter((x) => x.severity === "blocker" && !USER_LEVEL_DAY_KINDS.has(x.kind));
      expect(stuck, ctx).toEqual([]);
      // Every check that ran names its norm and source; incidents and checks agree.
      for (const c of result.dayRun.final.checks) expect(c.source, ctx).not.toBe("");
      for (const inc of result.dayRun.final.incidents) expect(result.dayRun.final.checks.find((c) => c.id === inc.kind)?.status, ctx).toBe(inc.severity);
    }
  });

  it("a generous, unhurried indoor brief gives a clean day", async () => {
    for (const eventType of EVENT_TYPES) {
      for (const guests of [10, 60, 250, 800]) {
        const input = brief({
          eventType,
          guests,
          budget: guests * 400,
          date: addDays(TODAY, 200),
          startTime: eventType === "conference" || eventType === "workshop" ? "10:00" : "17:00",
        });
        const { result } = await runToResult(input, { today: TODAY });
        const first = result.dayRun.first;
        expect(
          first.incidents.map((i) => `${i.severity} ${i.title}`),
          `${eventType} × ${guests}`,
        ).toEqual([]);
      }
    }
  });

  it("cutting a resource below its norm gives a finding about that resource, and the fix removes it without moving the venue end", async () => {
    const wedding = brief({ guests: 240, budget: 120000, date: "2027-01-20", constraints: { dietary: true, accessibility: true, kids: true, outdoor: false } });
    const outdoor = brief({
      eventType: "conference",
      guests: 400,
      budget: 200000,
      startTime: "10:00",
      constraints: { dietary: false, accessibility: true, kids: false, outdoor: true },
    });
    const conference = brief({ eventType: "conference", guests: 600, budget: 200000, startTime: "10:00" });
    type Cut = { name: string; input: EventInput; kind: DayIncidentKind; cut: (s: ScheduleDraft) => ScheduleDraft };
    const cuts: Cut[] = [
      { name: "bartenders", input: wedding, kind: "bar", cut: (s) => ({ ...s, staffing: { ...s.staffing!, bartenders: 1 } }) },
      { name: "servers", input: wedding, kind: "meal", cut: (s) => ({ ...s, staffing: { ...s.staffing!, servers: 6 } }) },
      { name: "check-in", input: conference, kind: "checkin", cut: (s) => ({ ...s, staffing: { ...s.staffing!, checkin: 1 } }) },
      { name: "buffet lines", input: conference, kind: "meal", cut: (s) => ({ ...s, staffing: { ...s.staffing!, buffetLines: 1 } }) },
      { name: "coat check", input: wedding, kind: "coatCheck", cut: (s) => ({ ...s, logistics: { ...s.logistics!, coatCheck: 1 } }) },
      { name: "toilets", input: outdoor, kind: "toilets", cut: (s) => ({ ...s, logistics: { ...s.logistics!, toilets: 2 } }) },
      { name: "accessible toilets", input: outdoor, kind: "accessibility", cut: (s) => ({ ...s, logistics: { ...s.logistics!, accessibleToilets: 0 } }) },
      { name: "parking", input: wedding, kind: "parking", cut: (s) => ({ ...s, logistics: { ...s.logistics!, parking: 10 } }) },
      { name: "rain plan", input: outdoor, kind: "weather", cut: (s) => ({ ...s, logistics: { ...s.logistics!, planB: "none" } }) },
      { name: "crew meals", input: wedding, kind: "crew", cut: (s) => ({ ...s, logistics: { ...s.logistics!, crewMeals: 0 } }) },
      { name: "dietary plates", input: wedding, kind: "dietary", cut: (s) => ({ ...s, logistics: { ...s.logistics!, specialMeals: 2 } }) },
      { name: "kids' hosts", input: wedding, kind: "kids", cut: (s) => ({ ...s, logistics: { ...s.logistics!, kidsHosts: 0 } }) },
      {
        name: "setup time",
        input: wedding,
        kind: "setup",
        cut: (s) => ({ ...s, blocks: s.blocks.map((b) => (b.kind === "setup" ? { ...b, start: fromMinutes(toMinutes(b.end) - 30) } : b)) }),
      },
    ];
    for (const c of cuts) {
      const { result, schedule } = await plannedDay(c.input);
      const base = simulateDay(c.input, schedule, result.budget);
      expect(
        base.incidents.filter((i) => i.kind === c.kind && i.severity === "blocker"),
        `${c.name}: no blocker before the cut`,
      ).toEqual([]);
      const cut = c.cut(schedule);
      const broken = simulateDay(c.input, cut, result.budget);
      expect(
        broken.incidents.some((i) => i.kind === c.kind),
        `${c.name}: cut gives a ${c.kind} finding`,
      ).toBe(true);
      const fixed = fixDay(c.input, cut, broken);
      const after = simulateDay(c.input, fixed.schedule, result.budget, { round: 2 });
      expect(
        after.incidents.filter((i) => i.kind === c.kind && i.severity === "blocker"),
        `${c.name}: fix removes it (${fixed.changes.join("; ")})`,
      ).toEqual([]);
      expect(after.metrics.plannedFinish, `${c.name}: venue end`).toBe(broken.metrics.plannedFinish);
    }
  });
});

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

describe("honest review: the agents send work back only for a real problem in the brief", () => {
  const reviewReturns = async (input: EventInput) => {
    const { result } = await runToResult(input, { today: TODAY });
    const returned = result.verdicts.filter((v) => v.outcome !== "approved");
    return { result, returned, blockers: returned.flatMap((v) => v.issues.filter((i) => i.severity === "blocker").map((i) => i.checkId)) };
  };

  it("approves every first draft of a sound brief: typical money per guest, months to go", async () => {
    const r = rng(11);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 80; i++) {
      const eventType = pick(EVENT_TYPES);
      const currency = pick(CURRENCIES);
      const guests = 10 + Math.floor(r() * 400);
      // Between the typical budget per guest for this event type and 1.5 times it.
      const ctx = buildContext(brief({ eventType, currency, guests }), TODAY);
      const typical = ctx.cateringBand.typical / ((PROFILES[eventType].shares.catering ?? 35) / 100);
      const input = brief({
        eventType,
        currency,
        guests,
        budget: Math.round(guests * typical * (1 + r() * 0.5)),
        date: addDays(TODAY, 160 + Math.floor(r() * 200)),
        startTime: eventType === "conference" || eventType === "workshop" ? "09:30" : pick(["12:00", "16:00", "18:00"]),
        constraints: { dietary: r() > 0.5, accessibility: r() > 0.7, kids: r() > 0.7, outdoor: r() > 0.7 },
      });
      const { result, returned } = await reviewReturns(input);
      expect(returned, JSON.stringify(input)).toEqual([]);
      expect(result.rounds, JSON.stringify(input)).toBe(1);
      expect(result.firstDrafts.budget, JSON.stringify(input)).toEqual(result.budget);
    }
  });

  it("thin money per guest: the budget comes back for food, and only for food", async () => {
    let cases = 0;
    for (const eventType of EVENT_TYPES) {
      for (const guests of [30, 120, 400]) {
        const ctx = buildContext(brief({ eventType, guests }), TODAY);
        // Enough for food and a venue, but the usual share for food falls under the per-guest minimum.
        const share = (PROFILES[eventType].shares.catering ?? 35) / 100;
        const perGuest = Math.max(ctx.essentialPerGuest / 0.85 + 1, (ctx.cateringBand.min / share) * 0.85);
        if ((perGuest * share) / 1.05 >= ctx.cateringBand.min) continue;
        const input = brief({ eventType, guests, budget: Math.ceil(perGuest * guests), date: addDays(TODAY, 200) });
        cases++;
        const { result, blockers } = await reviewReturns(input);
        const tag = `${eventType} × ${guests}`;
        expect(blockers, tag).toEqual(["budget.cateringFloor"]);
        expect(result.verdicts.find((v) => v.itemId === "budget")?.outcome, tag).toBe("sent_back");
        const food = result.budget.lines.find((l) => l.category === "catering")!.amount;
        expect(food / guests, tag).toBeGreaterThanOrEqual(ctx.cateringBand.min - 0.01);
        // The plan itself passes; a thin budget may still leave the day-of staff unpaid, which the day run hands to the user.
        expect(
          result.openIssues.filter((i) => i.severity === "blocker" && i.checkId !== "day.staffCost"),
          tag,
        ).toEqual([]);
      }
    }
    expect(cases).toBeGreaterThanOrEqual(EVENT_TYPES.length * 2);
  });

  it("a date a week away: the checklist goes to the user about the date, nothing else comes back", async () => {
    for (const eventType of EVENT_TYPES) {
      const input = brief({ eventType, guests: 60, budget: 60 * 400, date: addDays(TODAY, 7) });
      const { result, blockers } = await reviewReturns(input);
      expect(blockers, eventType).toEqual(["checklist.tooSoon"]);
      expect(result.verdicts.find((v) => v.itemId === "checklist")?.outcome, eventType).toBe("escalated");
      const card = result.escalations.find((e) => e.itemId === "checklist");
      expect(
        card?.options.map((o) => Object.keys(o.patch)[0]),
        eventType,
      ).toEqual(["date", "acceptShortNotice"]);
      // Keeping the date is a real answer: the plan goes ahead with the risk shown as a warning.
      const kept = await reviewReturns({ ...input, acceptShortNotice: true });
      expect(kept.returned, eventType).toEqual([]);
      expect(kept.result.openIssues.find((i) => i.checkId === "checklist.tooSoon")?.severity, eventType).toBe("warning");
    }
  });

  it("too many guests for the budget: the budget goes to the user, nothing is sent back for the agents to fake", async () => {
    for (const eventType of EVENT_TYPES) {
      const ctx = buildContext(brief({ eventType, guests: 200 }), TODAY);
      const input = brief({ eventType, guests: 200, budget: Math.floor(200 * ctx.essentialPerGuest * 0.6), date: addDays(TODAY, 200) });
      const { result, blockers } = await reviewReturns(input);
      expect(blockers, eventType).toEqual(["budget.essentials"]);
      expect(result.verdicts.find((v) => v.itemId === "budget")?.outcome, eventType).toBe("escalated");
      expect(
        result.escalations.find((e) => e.itemId === "budget")?.options.map((o) => Object.keys(o.patch)[0]),
        eventType,
      ).toEqual(["budget", "guests", "acceptLeanBudget"]);
    }
  });
});
