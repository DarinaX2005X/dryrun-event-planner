import type { Brief, BudgetDraft, ChecklistDraft, Draft, EventInput, Issue, ItemId, PlanResult, ScheduleDraft, TraceEvent, Verdict } from "../domain";
import { healthScore, type Snapshot } from "../checks";
import { planBrief, waves } from "./mastermind";
import { draftBudget, draftChecklist, draftSchedule, type DraftMode } from "./workhorse";
import { escalationsFor, judge } from "./devilsAdvocate";

export const MAX_ROUNDS = 3;

/** Optional language-model versions of the agents. Any method may return null to fall back to the tools. */
export interface AgentModel {
  name: string;
  enrichBrief(input: EventInput, brief: Brief): Promise<Partial<Pick<Brief, "summary" | "decisions">> | null>;
  work(itemId: ItemId, input: EventInput, brief: Brief, snap: Snapshot, previous: Draft | undefined, feedback: Issue[]): Promise<Draft | null>;
  critique(draft: Draft, input: EventInput, brief: Brief, ruleIssues: Issue[], round: number): Promise<Issue[] | null>;
}

export interface RunOptions {
  today: string;
  model?: AgentModel;
  /** Previous plan when re-planning after a curveball. */
  previous?: Pick<PlanResult, "budget" | "schedule" | "checklist">;
  /** Items to redo; the rest are carried over from `previous`. */
  dirty?: ItemId[];
  changeNote?: string;
  /** Milliseconds between trace events, so people can follow the work. */
  pace?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* runPipeline(input: EventInput, opts: RunOptions): AsyncGenerator<TraceEvent> {
  const pace = opts.pace ?? 0;
  const model = opts.model;
  const step = async () => {
    if (pace > 0) await sleep(pace);
  };

  yield { t: "mode", mode: model ? "live" : "offline", model: model?.name };

  /* ---------------- Mastermind ---------------- */
  const brief = planBrief(input, opts.today);
  if (opts.changeNote) brief.change = opts.changeNote;
  if (model) {
    try {
      const extra = await model.enrichBrief(input, brief);
      if (extra?.summary) brief.summary = extra.summary;
      if (extra?.decisions?.length) brief.decisions.push(...extra.decisions);
    } catch {
      /* keep the rules-based brief */
    }
    for (const item of brief.items) item.executor = "llm";
  }
  const dirty = new Set<ItemId>(opts.dirty ?? ["budget", "schedule", "checklist"]);
  const snap: Snapshot = {};
  if (opts.previous) {
    // Re-opened items start from the approved version, so Workhorse edits it instead of starting over.
    for (const id of ["budget", "schedule", "checklist"] as const) {
      (snap as Record<ItemId, Draft>)[id] = opts.previous[id];
      if (!dirty.has(id)) brief.items.find((i) => i.id === id)!.state = "unchanged";
    }
  }
  yield { t: "log", agent: "mastermind", round: 0, text: brief.summary };
  if (opts.changeNote) {
    yield {
      t: "log",
      agent: "mastermind",
      round: 0,
      text: `${opts.changeNote} Re-opening ${[...dirty].join(", ")}; ${
        brief.items
          .filter((i) => !dirty.has(i.id))
          .map((i) => i.id)
          .join(", ") || "nothing"
      } stays as it was.`,
    };
  }
  yield { t: "brief", brief: structuredClone(brief) };
  await step();

  /* ---------------- Rounds ---------------- */
  const firstDrafts: PlanResult["firstDrafts"] = {};
  const verdicts: Verdict[] = [];
  const feedback: Partial<Record<ItemId, Issue[]>> = {};
  const failures: Partial<Record<ItemId, number>> = {};
  const handedOver = new Set<ItemId>();
  const settled = new Set<ItemId>(brief.items.filter((i) => i.state === "unchanged").map((i) => i.id));
  let round = 0;

  const setState = (id: ItemId, state: (typeof brief.items)[number]["state"], r: number): TraceEvent => {
    brief.items.find((i) => i.id === id)!.state = state;
    return { t: "item", id, state, round: r };
  };

  while (settled.size < 3 && round < MAX_ROUNDS) {
    round++;
    for (const wave of waves(brief.items)) {
      const todo = wave.filter((id) => !settled.has(id));
      if (todo.length === 0) continue;

      // Workhorse: independent items in a wave run in parallel.
      for (const id of todo) yield setState(id, "in_progress", round);
      const produced = await Promise.all(
        todo.map(async (id) => {
          const item = brief.items.find((i) => i.id === id)!;
          // A budget the rules engine itself failed twice gets re-split with optional lines dropped;
          // one handed over from the model gets a normal tool-based revision first.
          const mode: DraftMode =
            round === 1 && !opts.previous ? "first" : (failures[id] ?? 0) >= 2 && id === "budget" && !handedOver.has(id) ? "tradeoff" : "revise";
          let draft: Draft | null = null;
          let used = item.tool;
          if (model && item.executor === "llm") {
            try {
              draft = await model.work(id, input, brief, snap, snap[id], feedback[id] ?? []);
              used = `${model.name} + ${item.tool}`;
            } catch {
              draft = null;
            }
          }
          let fellBack = false;
          if (!draft) {
            fellBack = Boolean(model && item.executor === "llm");
            draft = offlineDraft(id, input, brief, snap, mode);
          }
          return { id, draft, used, mode, fellBack };
        }),
      );

      for (const p of produced) {
        (snap as Record<ItemId, Draft>)[p.id] = p.draft;
        if (!firstDrafts[p.id]) (firstDrafts as Record<ItemId, Draft>)[p.id] = p.draft;
        yield {
          t: "log",
          agent: "workhorse",
          round,
          itemId: p.id,
          tool: p.used,
          text: describeWork(p.draft, p.mode, feedback[p.id]?.filter((i) => i.severity === "blocker").length ?? 0, p.fellBack),
        };
        yield { t: "draft", itemId: p.id, round, draft: p.draft };
        yield setState(p.id, "in_review", round);
      }
      await step();

      // Devil's Advocate reviews each produced item against the whole plan so far.
      // The model's critique runs for every produced item at once; the hard checks are instant.
      const critiques = await Promise.all(
        produced.map(async (p): Promise<Issue[]> => {
          if (!model) return [];
          try {
            const rules = judge(p.draft, input, brief.context, snap, round, MAX_ROUNDS).issues;
            const extra = (await model.critique(p.draft, input, brief, rules, round)) ?? [];
            // From the second round on, the model can only add warnings, so a review loop always ends.
            return round >= MAX_ROUNDS - 1 ? extra.map((i) => ({ ...i, severity: "warning" as const })) : extra;
          } catch {
            return [];
          }
        }),
      );
      for (const [n, p] of produced.entries()) {
        const verdict = judge(p.draft, input, brief.context, snap, round, MAX_ROUNDS, critiques[n]);
        verdicts.push(verdict);
        yield { t: "verdict", verdict };
        if (verdict.outcome === "approved") {
          settled.add(p.id);
          feedback[p.id] = [];
          yield setState(p.id, "approved", round);
        } else if (verdict.outcome === "escalated") {
          settled.add(p.id);
          yield setState(p.id, "escalated", round);
        } else {
          feedback[p.id] = verdict.issues;
          failures[p.id] = (failures[p.id] ?? 0) + 1;
          yield setState(p.id, "sent_back", round);
          if (failures[p.id] === 2) {
            const item = brief.items.find((i) => i.id === p.id)!;
            const note =
              item.executor === "llm"
                ? `${item.title} failed review twice. Re-assigning it to the rules engine so the numbers come straight from the tools.`
                : p.id === "budget"
                  ? "Budget failed review twice. Re-splitting it: optional lines (favors, decor, photo, entertainment) are dropped to protect food and the venue."
                  : `${item.title} failed review twice. Narrowing the task to the failed checks only.`;
            if (item.executor === "llm") handedOver.add(p.id);
            item.executor = "tools";
            yield { t: "log", agent: "mastermind", round, itemId: p.id, text: note };
          }
        }
      }
      await step();
    }
  }

  /* ---------------- Final pass ---------------- */
  const budget = snap.budget as BudgetDraft;
  const schedule = snap.schedule as ScheduleDraft;
  const checklist = snap.checklist as ChecklistDraft;
  const finalIssues: Issue[] = [];
  for (const d of [budget, schedule, checklist] as Draft[]) {
    const last = [...verdicts].reverse().find((v) => v.itemId === d.kind);
    const llmIssues = last?.issues.filter((i) => i.source === "llm").map((i) => ({ ...i, severity: "warning" as const })) ?? [];
    finalIssues.push(...judge(d, input, brief.context, snap, MAX_ROUNDS, MAX_ROUNDS, llmIssues).issues);
  }
  const escalations = escalationsFor(input, brief.context, finalIssues);
  for (const e of escalations) yield { t: "escalation", escalation: e };
  const health = healthScore(finalIssues);
  yield {
    t: "log",
    agent: "devil",
    round,
    text:
      finalIssues.length === 0
        ? "Final pass: every check passes. Nothing left to argue about."
        : `Final pass: ${finalIssues.filter((i) => i.severity === "blocker").length} blocker(s) and ${finalIssues.filter((i) => i.severity === "warning").length} risk(s) left for you to see.`,
  };

  const result: PlanResult = {
    input,
    mode: model ? "live" : "offline",
    model: model?.name,
    brief: structuredClone(brief),
    budget,
    schedule,
    checklist,
    firstDrafts: opts.previous ? { budget: opts.previous.budget, schedule: opts.previous.schedule, checklist: opts.previous.checklist } : firstDrafts,
    verdicts,
    openIssues: finalIssues,
    escalations,
    rounds: round,
    health,
    changeNote: opts.changeNote,
  };
  yield { t: "result", result };
}

function offlineDraft(id: ItemId, input: EventInput, brief: Brief, snap: Snapshot, mode: DraftMode): Draft {
  switch (id) {
    case "budget":
      return draftBudget(input, brief, mode);
    case "schedule":
      return draftSchedule(input, brief, mode === "tradeoff" ? "revise" : mode);
    case "checklist":
      return draftChecklist(input, brief, snap.budget, mode === "tradeoff" ? "revise" : mode);
  }
}

function describeWork(d: Draft, mode: DraftMode, fixes: number, fellBack: boolean): string {
  const prefix = fellBack ? "The model did not return a usable draft, so the rules engine took over. " : "";
  const verb = mode === "first" ? "First draft" : `Revised after ${fixes} fix request${fixes === 1 ? "" : "s"}`;
  switch (d.kind) {
    case "budget": {
      const sum = d.lines.reduce((s, l) => s + l.amount, 0);
      return `${prefix}${verb}: ${d.lines.length} budget lines totalling ${sum.toLocaleString("en-US")}.`;
    }
    case "schedule":
      return `${prefix}${verb}: ${d.blocks.length} blocks from ${d.blocks[0]?.start} to ${d.blocks[d.blocks.length - 1]?.end}.`;
    case "checklist": {
      const rush = d.tasks.filter((t) => t.rush).length;
      return `${prefix}${verb}: ${d.tasks.length} tasks${rush ? `, ${rush} marked rush` : ""}.`;
    }
  }
}

/** Runs the pipeline to completion and returns the result plus the full trace. */
export async function runToResult(input: EventInput, opts: RunOptions): Promise<{ result: PlanResult; trace: TraceEvent[] }> {
  const trace: TraceEvent[] = [];
  let result: PlanResult | undefined;
  for await (const ev of runPipeline(input, opts)) {
    trace.push(ev);
    if (ev.t === "result") result = ev.result;
  }
  if (!result) throw new Error("Pipeline finished without a result");
  return { result, trace };
}
