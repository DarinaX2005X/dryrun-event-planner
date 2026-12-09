import { describe, expect, it } from "vitest";
import { runToResult, type AgentModel } from "@/lib/agents/orchestrator";
import { planBrief, waves, affectedItems } from "@/lib/agents/mastermind";
import { applyCurveball } from "@/lib/curveballs";
import type { Draft, TraceEvent } from "@/lib/domain";
import { daysBetween } from "@/lib/tools/dates";
import { TODAY, brief } from "../support/fixtures";

const verdicts = (trace: TraceEvent[]) => trace.flatMap((e) => (e.t === "verdict" ? [e.verdict] : []));

describe("Mastermind", () => {
  it("builds a task graph where the checklist waits for the budget", () => {
    const b = planBrief(brief(), TODAY);
    expect(b.items.map((i) => i.id)).toEqual(["budget", "schedule", "checklist"]);
    expect(b.items.find((i) => i.id === "checklist")?.dependsOn).toEqual(["budget"]);
    expect(waves(b.items)).toEqual([["budget", "schedule"], ["checklist"]]);
    for (const item of b.items) expect(item.acceptance.length).toBeGreaterThan(2);
  });
  it("reads the context: pace, money and constraints change the decisions", () => {
    const rushed = planBrief(brief({ date: "2026-12-14", constraints: { kids: true, dietary: true, outdoor: false, accessibility: false } }), TODAY);
    expect(rushed.context.pace).toBe("last-minute");
    expect(rushed.decisions.map((d) => d.id)).toEqual(expect.arrayContaining(["pace", "money", "kids", "dietary"]));
    const lean = planBrief(brief({ budget: 3000, guests: 120 }), TODAY);
    expect(lean.decisions.find((d) => d.id === "money")?.text).toContain("something has to give");
    expect(planBrief(brief({ date: "2027-12-01" }), TODAY).context.pace).toBe("comfortable");
  });
  it("assigns leads for big events and a host for small ones", () => {
    expect(planBrief(brief({ guests: 300 }), TODAY).roles).toContain("Event lead");
    expect(planBrief(brief({ guests: 12, eventType: "birthday" }), TODAY).roles).toEqual(["Host", "Helper"]);
  });
});

describe("review loop (rules engine)", () => {
  it("sends the first drafts back and ends with a plan that passes every hard check", async () => {
    const input = brief({ constraints: { dietary: true, kids: true, outdoor: true, accessibility: false } });
    const { result, trace } = await runToResult(input, { today: TODAY });
    const v = verdicts(trace);
    expect(v.filter((x) => x.round === 1).every((x) => x.outcome === "sent_back")).toBe(true);
    expect(v.find((x) => x.itemId === "budget" && x.round === 1)?.issues.map((i) => i.checkId)).toContain("budget.sum");
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(input.budget);
    expect(result.openIssues.filter((i) => i.severity === "blocker")).toEqual([]);
    expect(result.rounds).toBe(2);
    for (const t of result.checklist.tasks) {
      expect(t.due >= TODAY).toBe(true);
      expect(t.due < input.date).toBe(true);
    }
    expect(result.schedule.blocks.some((b) => b.kind === "kids")).toBe(true);
    expect(result.schedule.blocks[0].kind).toBe("weather");
    expect(result.firstDrafts.budget?.lines.reduce((s, l) => s + l.amount, 0)).not.toBe(input.budget);
  });

  it("states move queued -> in progress -> in review -> sent back -> approved", async () => {
    const { trace } = await runToResult(brief(), { today: TODAY });
    const states = trace.flatMap((e) => (e.t === "item" && e.id === "budget" ? [e.state] : []));
    expect(states).toEqual(["in_progress", "in_review", "sent_back", "in_progress", "in_review", "approved"]);
  });

  it("is deterministic for the same brief and day", async () => {
    const a = await runToResult(brief(), { today: TODAY });
    const b = await runToResult(brief(), { today: TODAY });
    expect(a.result).toEqual(b.result);
  });

  it("escalates a budget that cannot cover the guests, with options", async () => {
    const { result } = await runToResult(brief({ eventType: "meetup", budget: 600, guests: 80 }), { today: TODAY });
    const e = result.escalations.find((x) => x.itemId === "budget");
    expect(e?.options.map((o) => Object.keys(o.patch)[0])).toEqual(["budget", "guests", "acceptLeanBudget"]);
    expect(result.health).toBeLessThan(80);
  });

  it("compresses a rushed checklist and offers to move the date", async () => {
    const { result } = await runToResult(brief({ date: "2026-12-19" }), { today: TODAY });
    expect(result.checklist.tasks.some((t) => t.rush)).toBe(true);
    const move = result.escalations.find((e) => e.itemId === "checklist");
    expect(move?.options[0].patch.date && daysBetween(TODAY, move.options[0].patch.date)).toBeGreaterThan(14);
  });

  it("protects food money for a lean budget", async () => {
    const input = brief({ eventType: "birthday", budget: 60000, currency: "INR", guests: 25, date: "2026-12-18" });
    const { result } = await runToResult(input, { today: TODAY });
    const food = result.budget.lines.find((l) => l.category === "catering")!.amount;
    expect(food / input.guests).toBeGreaterThanOrEqual(12 * 84 - 0.01);
  });
});

describe("curveballs", () => {
  it("re-plans only the affected items and keeps the rest", async () => {
    const base = await runToResult(brief(), { today: TODAY });
    const { input, note } = applyCurveball(base.result.input, { kind: "dateEarlier", days: 14 }, TODAY);
    expect(note).toContain("moved");
    const { result, trace } = await runToResult(input, {
      today: TODAY,
      previous: base.result,
      dirty: affectedItems({ kind: "dateEarlier", days: 14 }),
      changeNote: note,
    });
    expect(result.budget).toEqual(base.result.budget);
    expect(result.schedule).toEqual(base.result.schedule);
    expect(result.checklist).not.toEqual(base.result.checklist);
    expect(trace.some((e) => e.t === "item" && e.id === "budget" && e.state === "in_progress")).toBe(false);
  });
  it("budget cut keeps the exact total", async () => {
    const base = await runToResult(brief(), { today: TODAY });
    const ball = { kind: "budgetCut" as const, percent: 20 };
    const { input } = applyCurveball(base.result.input, ball, TODAY);
    const { result } = await runToResult(input, { today: TODAY, previous: base.result, dirty: affectedItems(ball) });
    expect(input.budget).toBe(16000);
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(16000);
  });
  it("a cancelled vendor adds an urgent replacement task and more contingency", async () => {
    const base = await runToResult(brief(), { today: TODAY });
    const ball = { kind: "vendorCancel" as const, category: "catering" as const };
    const { input } = applyCurveball(base.result.input, ball, TODAY);
    const { result } = await runToResult(input, { today: TODAY, previous: base.result, dirty: affectedItems(ball) });
    const replace = result.checklist.tasks.find((t) => /replacement/.test(t.title));
    expect(replace && daysBetween(TODAY, replace.due)).toBeLessThanOrEqual(2);
    expect(result.budget.lines.find((l) => l.category === "contingency")!.amount).toBeGreaterThanOrEqual(2000);
  });
  it("never moves the date into the past", () => {
    const { input } = applyCurveball(brief({ date: "2026-12-15" }), { kind: "dateEarlier", days: 30 }, TODAY);
    expect(input.date).toBe("2026-12-10");
  });
});

describe("live mode with a model", () => {
  const scripted = (overrides: Partial<AgentModel> = {}): AgentModel => ({
    name: "fake-model",
    enrichBrief: async () => ({ summary: "Model summary.", decisions: [{ id: "ai1", topic: "Venue", text: "Pick a hall near transit." }] }),
    work: async () => null,
    critique: async () => [],
    ...overrides,
  });

  it("uses the model's brief and falls back to the tools when work fails", async () => {
    const { result, trace } = await runToResult(brief(), {
      today: TODAY,
      model: scripted({
        work: async () => {
          throw new Error("timeout");
        },
      }),
    });
    expect(result.mode).toBe("live");
    expect(result.brief.summary).toBe("Model summary.");
    expect(result.brief.decisions.some((d) => d.id === "ai1")).toBe(true);
    expect(trace.some((e) => e.t === "log" && e.text.includes("rules engine took over"))).toBe(true);
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(20000);
  });

  it("re-assigns an item that the model fails twice, and model critiques can only warn late", async () => {
    let calls = 0;
    const badBudget: Draft = {
      kind: "budget",
      total: 20000,
      lines: [{ category: "venue", label: "Venue", amount: 20000, note: "", why: { agent: "workhorse", reason: "" } }],
    };
    const model = scripted({
      work: async (id) => (id === "budget" ? (calls++, badBudget) : null),
      critique: async (d) => [{ checkId: "llm.x", itemId: d.kind, severity: "blocker", title: "Model objection", evidence: "e", fix: "f", source: "llm" }],
    });
    const { result, trace } = await runToResult(brief(), { today: TODAY, model });
    expect(calls).toBe(2);
    expect(trace.some((e) => e.t === "log" && e.agent === "mastermind" && e.text.includes("Re-assigning"))).toBe(true);
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(20000);
    expect(result.rounds).toBeLessThanOrEqual(3);
    expect(result.openIssues.filter((i) => i.source === "llm").every((i) => i.severity === "warning")).toBe(true);
  });
});
