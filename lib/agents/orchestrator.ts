import type {
  Brief,
  BudgetDraft,
  ChecklistDraft,
  DayLogistics,
  DayRun,
  DayVerdict,
  Draft,
  EventInput,
  Issue,
  ItemId,
  PlanResult,
  ScheduleDraft,
  Staffing,
  TraceEvent,
  Verdict,
} from "../domain";
import { healthScore, type Snapshot } from "../checks";
import { fixDay, judgeDay, MAX_DAY_ROUNDS, planDay, simulateDay, withBuffers } from "../dayrun";
import { DRINKS } from "../dayrun/norms";
import { PROFILES, TASK_TEMPLATES, scaledLead } from "../profiles";
import { scheduleTasks } from "../tools/checklistBuilder";
import { formatDay } from "../tools/dates";
import { plural } from "../text";
import { assignRoles } from "./mastermind";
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
  /** Optional second opinion on the simulated day; its findings are always warnings so the fix loop stays deterministic. */
  critiqueDay?(run: DayRun, input: EventInput, brief: Brief): Promise<Issue[] | null>;
  /**
   * Optional: the model proposes day-of staff and logistics for the approved run of show. It gets the rules proposal
   * (`schedule.staffing`, `schedule.logistics`) as a starting point; counts it returns are validated and clamped by code.
   */
  planDay?(input: EventInput, brief: Brief, schedule: ScheduleDraft): Promise<DayProposal | null>;
}

/** What the model may change in the day plan: whole counts only, with a reason. */
export interface DayProposal {
  staffing?: Partial<Pick<Staffing, "bartenders" | "checkin" | "servers" | "buffetLines">>;
  logistics?: Partial<Pick<DayLogistics, "toilets" | "accessibleToilets" | "coatCheck" | "parking" | "crewMeals" | "specialMeals" | "kidsHosts">>;
  reason?: string;
}

/** Applies a model's day proposal: only known fields, whole numbers between 0 and 4x the guest count, at least one bartender. */
export function acceptDayProposal(planned: ScheduleDraft, p: DayProposal, guests = 5000): ScheduleDraft {
  const clamp = (v: unknown, fallback: number, min = 0) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(min, Math.round(v)), Math.max(min, guests * 4)) : fallback;
  const s = planned.staffing!;
  const l = planned.logistics!;
  const reason = typeof p.reason === "string" && p.reason.trim() ? p.reason.trim().slice(0, 400) : undefined;
  const staffing: Staffing = {
    ...s,
    bartenders: clamp(p.staffing?.bartenders, s.bartenders, 1),
    checkin: clamp(p.staffing?.checkin, s.checkin),
    servers: clamp(p.staffing?.servers, s.servers, 1),
    buffetLines: clamp(p.staffing?.buffetLines, s.buffetLines, 1),
    why: reason ? { agent: "workhorse", reason } : s.why,
  };
  const logistics: DayLogistics = {
    ...l,
    toilets: clamp(p.logistics?.toilets, l.toilets),
    accessibleToilets: clamp(p.logistics?.accessibleToilets, l.accessibleToilets),
    coatCheck: clamp(p.logistics?.coatCheck, l.coatCheck),
    parking: clamp(p.logistics?.parking, l.parking),
    crewMeals: clamp(p.logistics?.crewMeals, l.crewMeals),
    specialMeals: clamp(p.logistics?.specialMeals, l.specialMeals),
    kidsHosts: clamp(p.logistics?.kidsHosts, l.kidsHosts),
  };
  return { ...planned, staffing, logistics };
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

  // The checklist books every paid budget line, so it remembers which lines it was built from.
  let checklistBuiltOn: string | undefined;

  while (settled.size < 3 && round < MAX_ROUNDS) {
    round++;
    for (const wave of waves(brief.items)) {
      // A checklist approved against an older budget is redone when the revised budget pays for different lines.
      if (wave.includes("checklist") && settled.has("checklist") && checklistBuiltOn !== undefined && checklistBuiltOn !== paidKey(snap.budget)) {
        settled.delete("checklist");
        yield {
          t: "log",
          agent: "mastermind",
          round,
          itemId: "checklist",
          text: "The revised budget pays for different lines than the one the checklist was built on, so the checklist is redone against it.",
        };
      }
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
            draft = offlineDraft(id, input, brief, snap, mode, feedback[id] ?? []);
          }
          // Day-of staff booked by an earlier day run stays booked when the run of show is redrawn; the next day run re-checks it.
          const prevStaff = snap.schedule?.staffing;
          if (draft.kind === "schedule" && !draft.staffing && prevStaff) draft = { ...draft, staffing: prevStaff };
          return { id, draft, used, mode, fellBack };
        }),
      );

      for (const p of produced) {
        (snap as Record<ItemId, Draft>)[p.id] = p.draft;
        if (p.id === "checklist") checklistBuiltOn = paidKey(snap.budget);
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

  /* ---------------- Run the day ---------------- */
  // The approved plan is lived through minute by minute; Devil's Advocate reads the result,
  // and Workhorse's day-run fixer changes staff and timings until the day holds.
  yield {
    t: "log",
    agent: "mastermind",
    round,
    itemId: "schedule",
    text: `Running the day: ${input.guests} guests through the approved run of show, minute by minute, to see where it breaks.`,
  };
  // Workhorse books the day-of staff and logistics from the plan and usual ratios (or keeps what an earlier run booked).
  let daySchedule = snap.schedule as ScheduleDraft;
  if (!daySchedule.staffing || !daySchedule.logistics) {
    // Run-of-show practice first: a buffer after every block that tends to overrun, taken from the open last block.
    const buffered = daySchedule.staffing ? { blocks: daySchedule.blocks, changes: [] } : withBuffers(daySchedule.blocks);
    let planned = planDay(input, { ...daySchedule, blocks: buffered.blocks });
    let tool = "Staffing planner";
    if (model?.planDay) {
      try {
        const proposal = await model.planDay(input, brief, planned);
        if (proposal) {
          planned = acceptDayProposal(planned, proposal, input.guests);
          tool = `${model.name} + Staffing planner`;
        }
      } catch {
        /* keep the rules proposal */
      }
    }
    daySchedule = planned;
    yield {
      t: "log",
      agent: "workhorse",
      round,
      itemId: "schedule",
      tool,
      text: `Booked the day: ${planned.staffing!.why.reason} ${planned.logistics!.why.reason}${buffered.changes.length ? ` Run of show: ${buffered.changes.join("; ")}.` : ""}`,
    };
    yield { t: "draft", itemId: "schedule", round, draft: daySchedule };
  }
  const dayVerdicts: DayVerdict[] = [];
  let firstRun: DayRun | undefined;
  let dayRun: DayRun | undefined;
  for (let dayRound = 1; dayRound <= MAX_DAY_ROUNDS; dayRound++) {
    dayRun = simulateDay(input, daySchedule, snap.budget, { round: dayRound });
    firstRun ??= dayRun;
    yield { t: "dayrun", run: dayRun };
    await step();
    let extra: Issue[] = [];
    if (model?.critiqueDay && dayRound === 1) {
      try {
        extra = dropRepeats(
          ((await model.critiqueDay(dayRun, input, brief)) ?? []).map((i) => ({ ...i, severity: "warning" as const })),
          dayRun,
        );
      } catch {
        extra = [];
      }
    }
    const verdict = judgeDay(dayRun, extra);
    dayVerdicts.push(verdict);
    yield { t: "dayverdict", verdict };
    if (verdict.outcome !== "sent_back") break;
    const fix = fixDay(input, daySchedule, dayRun);
    daySchedule = fix.schedule;
    yield {
      t: "log",
      agent: "workhorse",
      round: dayRound,
      itemId: "schedule",
      tool: "Day-run fixer",
      text: `Fixed the day: ${fix.changes.join("; ") || "no change possible"}.`,
    };
    yield { t: "draft", itemId: "schedule", round: round + dayRound, draft: daySchedule };
    await step();
  }
  snap.schedule = daySchedule;
  const finalDayRun = dayRun as DayRun;

  // Day-of staff is a booking like any other: it goes on the checklist with a real due date.
  const staff = daySchedule.staffing;
  const extras = daySchedule.logistics;
  const list = snap.checklist;
  // A small party's host can pour the drinks; from a real crowd up, staff is booked.
  if (staff && list && (input.guests >= 30 || staff.bartenders > 1) && !list.tasks.some((t) => t.category === "staffing")) {
    const template = TASK_TEMPLATES.find((t) => t.category === "staffing");
    const lead = template ? scaledLead(template, PROFILES[input.eventType]).lead : 14;
    const station = DRINKS[input.eventType].station === "bar" ? "bartender" : "barista";
    const who = [
      `${staff.bartenders} ${staff.bartenders === 1 ? station : `${station}s`}`,
      staff.checkin > 0 ? `${staff.checkin} check-in staff` : "",
      extras?.coatCheck ? `${extras.coatCheck} coat-check staff` : "",
      extras && extras.crewShifts > 1 ? "a second crew shift" : "",
    ]
      .filter(Boolean)
      .join(", ");
    const [task] = scheduleTasks(
      [
        {
          title: `Book ${who} for the day`,
          category: "staffing",
          lead,
          owner: assignRoles(input).logistics,
          why: {
            agent: "workhorse",
            reason: `Day-of staff for ${input.guests} guests, sized from the usual ratios and checked against the day run's queues.`,
          },
        },
      ],
      input.date,
      opts.today,
    );
    snap.checklist = { ...list, tasks: [...list.tasks, { ...task, id: "t-staff" }].sort((a, b) => a.due.localeCompare(b.due)) };
    yield {
      t: "log",
      agent: "workhorse",
      round,
      itemId: "checklist",
      tool: "Lead-time calculator",
      text: `Added "${task.title}" to the checklist, due ${formatDay(task.due)}.`,
    };
    yield { t: "draft", itemId: "checklist", round: round + 1, draft: snap.checklist };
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
  const lastDayVerdict = dayVerdicts[dayVerdicts.length - 1];
  finalIssues.push(...(lastDayVerdict?.issues ?? []));
  const escalations = escalationsFor(input, brief.context, finalIssues, finalDayRun.metrics.staffCost);
  for (const e of escalations) yield { t: "escalation", escalation: e };
  const health = healthScore(finalIssues);
  yield {
    t: "log",
    agent: "devil",
    round,
    text:
      finalIssues.length === 0
        ? "Final pass: every check passes. Nothing left to argue about."
        : `Final pass: ${plural(finalIssues.filter((i) => i.severity === "blocker").length, "blocker")} and ${plural(finalIssues.filter((i) => i.severity === "warning").length, "risk")} left for you to see.`,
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
    dayRun: { first: firstRun ?? finalDayRun, final: finalDayRun, verdicts: dayVerdicts },
  };
  yield { t: "result", result };
}

/** Words that mark each simulator incident; a model remark about the same thing repeats the simulator and is dropped. */
const INCIDENT_WORDS: Record<string, RegExp> = {
  bar: /\bbar|bartender|drink/i,
  checkin: /check-?in|registration|entrance line|door line/i,
  meal: /dinner|lunch|meal|course|server|buffet/i,
  overtime: /overtime|overrun|runs? (late|over)|past the venue/i,
  staffCost: /staff cost|staffing line/i,
  toilets: /toilet|restroom|bathroom/i,
  coatCheck: /coat/i,
  parking: /parking|shuttle/i,
  setup: /setup|set-up|load-in/i,
  curfew: /noise|quiet hours|curfew/i,
  crew: /crew|vendor meal|staff break/i,
  weather: /rain|weather|tent/i,
  accessibility: /accessib|wheelchair|step-free/i,
  kids: /\bkids?\b|children/i,
  dietary: /dietary|allerg|vegetarian|vegan/i,
};

export function dropRepeats(remarks: Issue[], run: DayRun): Issue[] {
  const covered = run.incidents.map((i) => INCIDENT_WORDS[i.kind]).filter(Boolean);
  return remarks.filter((r) => !covered.some((re) => re.test(`${r.title} ${r.evidence}`)));
}

function offlineDraft(id: ItemId, input: EventInput, brief: Brief, snap: Snapshot, mode: DraftMode, feedback: Issue[]): Draft {
  switch (id) {
    case "budget":
      return draftBudget(input, brief, mode, feedback, bookedStaffCost(input, snap.schedule));
    case "schedule":
      return draftSchedule(input);
    case "checklist":
      return draftChecklist(input, brief, snap.budget);
  }
}

/** What the day-of staff an earlier day run booked costs for this brief; 0 before any day run. */
export function bookedStaffCost(input: EventInput, schedule: ScheduleDraft | undefined): number {
  if (!schedule?.staffing || !schedule.logistics) return 0;
  return simulateDay(input, schedule, undefined).metrics.staffCost;
}

/** Budget categories with money on them: the checklist books exactly these. */
function paidKey(budget: BudgetDraft | undefined): string {
  return (budget?.lines ?? [])
    .filter((l) => l.amount > 0)
    .map((l) => l.category)
    .sort()
    .join(",");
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
