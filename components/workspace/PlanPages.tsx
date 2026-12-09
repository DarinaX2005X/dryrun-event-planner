"use client";

import { AGENT, AgentSign, Call, Ledger, Page, PlanLine, TaskItem, money, type LedgerLine, type LineCheck, type PageState } from "@/components/kit";
import type { BudgetDraft, ChecklistDraft, Draft, Escalation, Issue, ItemId, ItemState, PlanContext, ScheduleDraft, WorkItem } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import { daysBetween, formatDay, toMinutes } from "@/lib/tools/dates";

const PAGE_STATE: Record<ItemState, PageState> = {
  queued: "queued",
  in_progress: "drafting",
  in_review: "standby",
  sent_back: "hold",
  escalated: "yours",
  approved: "go",
  unchanged: "go",
};

export const PART_NAME: Record<ItemId, string> = { budget: "Budget", schedule: "The day", checklist: "Checklist" };

/** What each part will hold, said on the empty board before the run. */
export const PART_PROMISE: Record<ItemId, string> = {
  budget: "Every line of spending, added up against your budget.",
  schedule: "The day block by block, run minute by minute against the hour the venue closes.",
  checklist: "What to book and by when, counted back from the date.",
};

/** Words for how far a date is from today. */
export function fromToday(today: string, due: string): string {
  const d = daysBetween(today, due);
  if (d <= 0) return "today";
  if (d === 1) return "tomorrow";
  if (d < 7) return `in ${d} days`;
  const w = Math.round(d / 7);
  return d % 7 === 0 ? `in ${w} week${w > 1 ? "s" : ""}` : `in ${d} days`;
}

/** The latest verdict lines for a part, with issues to open inside the page. */
function lastIssues(run: RunState, id: ItemId, round: number): Issue[] {
  for (let i = run.lines.length - 1; i >= 0; i--) {
    const v = run.lines[i].verdict;
    if (v && v.itemId === id && v.round === round) return v.issues;
  }
  return [];
}

function callWord(state: PageState, round: number): string | undefined {
  if (state === "yours") return "Needs your decision";
  if (state === "go" && round > 1) return `Approved after ${round - 1} return${round > 2 ? "s" : ""}`;
  return undefined;
}

/** Minutes from one clock time to a later one, across midnight if needed. */
function span(from: string, to: string): number {
  const d = toMinutes(to) - toMinutes(from);
  return d < 0 ? d + 1440 : d;
}

/**
 * How much of its limit a part uses, from the real numbers, for the length of the tape on its board:
 * the budget's lines against the budget, the day's run against the hour the venue must be empty,
 * the last deadline of the checklist against the days left to the event.
 */
function fillOf(draft: Draft | undefined, run: RunState, budget: number, ctx: PlanContext): number | undefined {
  if (!draft) return undefined;
  if (draft.kind === "budget") return budget > 0 ? draft.total / budget : undefined;
  if (draft.kind === "schedule") {
    const day = run.dayRuns[run.dayRuns.length - 1];
    const startAt = day?.blocks[0]?.actualStart;
    if (!day || !startAt) return undefined;
    const hours = span(startAt, day.metrics.plannedFinish);
    return hours > 0 ? span(startAt, day.metrics.actualFinish) / hours : undefined;
  }
  const last = draft.tasks.reduce((m, t) => Math.max(m, daysBetween(ctx.today, t.due)), 0);
  return ctx.daysLeft > 0 ? last / ctx.daysLeft : undefined;
}

export function PartPage({
  item,
  run,
  first,
  context,
  budget,
  currency,
  guests,
  compact,
}: {
  item: WorkItem;
  run: RunState;
  first?: Draft;
  context: PlanContext;
  budget: number;
  currency: string;
  guests: number;
  compact?: boolean;
}) {
  const st = run.states[item.id] ?? { state: "queued" as ItemState, round: 0 };
  const draft = run.drafts[item.id];
  const round = Math.max(draft?.round ?? 1, 1);
  const asks = run.result ? [] : run.escalations.filter((e) => e.itemId === item.id);
  const pageState: PageState = asks.length ? "yours" : PAGE_STATE[st.state];
  const held = st.state === "sent_back";
  const done = st.state === "approved" || st.state === "unchanged";
  // The return stays on the revised page: what was sent back, with its numbers, and that it is now fixed.
  const returned = held ? lastIssues(run, item.id, st.round) : round > 1 ? lastIssues(run, item.id, round - 1).filter((i) => i.severity === "blocker") : [];
  const returnedRound = held ? st.round : round - 1;
  const risks = done ? lastIssues(run, item.id, st.round).filter((i) => i.severity === "warning") : [];
  const blockers = returned.filter((i) => i.severity === "blocker").length;
  const old = round > 1 ? first : undefined;
  // A held figure opens inside its own line as a small tape: your figure against the least that holds.
  const lineChecks = held && !compact && draft?.draft.kind === "budget" ? checksOnLines(returned, draft.draft, context, guests, currency, st.round) : {};
  const onLines = new Set(Object.values(lineChecks).map((c) => c.checkId));
  const inHeld = returned.filter((i) => !onLines.has(i.checkId));

  return (
    <Page
      key={`${item.id}-${round}`}
      title={PART_NAME[item.id]}
      round={round}
      state={pageState}
      owner={st.state === "in_review" || st.state === "sent_back" || st.state === "escalated" ? "devil" : "workhorse"}
      callWord={callWord(pageState, round)}
      arrive={round > 1 && st.state === "in_progress"}
      headingLevel={3}
      fill={pageState === "yours" ? undefined : fillOf(draft?.draft, run, budget, context)}
    >
      {asks.map((e) => (
        <Ask key={e.question} ask={e} compact={compact} />
      ))}
      {draft ? (
        <>
          {/* Until the question itself arrives, the check that passed this part to the person says why. */}
          {st.state === "escalated" && !asks.length && !run.result && (
            <Held issues={compact ? [] : lastIssues(run, item.id, st.round)} round={st.round} kind="yours" word={`Check ${st.round} leaves this one to you`} />
          )}
          {inHeld.length > 0 && !compact && (
            <Held
              issues={inHeld}
              round={returnedRound}
              kind={held ? "hold" : done ? "go" : "standby"}
              word={
                held ? `Sent back after check ${returnedRound}` : done ? `Fixed after check ${returnedRound}` : `Fixing what check ${returnedRound} sent back`
              }
            />
          )}
          {draft.draft.kind === "budget" && (
            <BudgetBody
              draft={draft.draft}
              old={old as BudgetDraft | undefined}
              budget={budget}
              currency={currency}
              compact={compact}
              checks={lineChecks}
              held={held}
            />
          )}
          {draft.draft.kind === "schedule" && <ScheduleBody draft={draft.draft} old={old as ScheduleDraft | undefined} compact={compact} />}
          {draft.draft.kind === "checklist" && (
            <ChecklistBody draft={draft.draft} old={old as ChecklistDraft | undefined} today={context.today} compact={compact} />
          )}
          {risks.length > 0 && !compact && <Held issues={risks} round={st.round} kind="standby" word="Risks to watch" />}
          {compact && (returned.length > 0 || risks.length > 0) && (
            <p className={`ws-more${held ? " ws-more--hold" : ""}`}>
              {held
                ? `Sent back: ${returned[0].title}`
                : blockers
                  ? `${blockers} fix${blockers > 1 ? "es" : ""} from check ${returnedRound}${risks.length ? `, ${risks.length} risk${risks.length > 1 ? "s" : ""} noted` : ""}`
                  : `${risks.length} risk${risks.length > 1 ? "s" : ""} noted`}
            </p>
          )}
        </>
      ) : (
        <p className="ws-pagetext">
          {item.dependsOn.length && st.state === "queued"
            ? `Starts when the ${item.dependsOn.map((d) => PART_NAME[d].toLowerCase()).join(" and ")} is drafted.`
            : `${AGENT.workhorse.name} drafts this with the ${item.tool.toLowerCase()}.`}
        </p>
      )}
    </Page>
  );
}

/** Before a run, and while Mastermind reads the brief: the three parts as empty boards, saying what each will hold. */
export function WaitingPage({ id }: { id: ItemId }) {
  return (
    <Page title={PART_NAME[id]} state="queued">
      <p className="ws-pagetext ws-pagetext--quiet">{PART_PROMISE[id]}</p>
    </Page>
  );
}

/** A question the agents cannot settle: it stands on the part's board until the plan is finished and offers it. */
function Ask({ ask, compact }: { ask: Escalation; compact?: boolean }) {
  return (
    <div className="ws-ask">
      <p className="ws-ask__q">{ask.question}</p>
      {!compact && <p className="ws-ask__detail">{ask.detail}</p>}
      <ul className="ws-ask__opts" aria-label="Your options">
        {ask.options.map((o) => (
          <li key={o.label}>{o.label}</li>
        ))}
      </ul>
      <p className="ws-ask__when">You pick one when the plan is finished, and the agents re-plan with it.</p>
    </div>
  );
}

/** Devil's Advocate's check, opened inside the page above the lines it is about. */
function Held({ issues, round, kind, word }: { issues: Issue[]; round: number; kind: "hold" | "go" | "standby" | "yours"; word: string }) {
  return (
    <div className={`ws-held ws-held--${kind}`}>
      <Call kind={kind} word={word} />
      {issues.map((i) => (
        <div className="ws-held__item" key={i.checkId + i.title}>
          <p className="ws-held__title">{i.title}</p>
          <p className="pline__evidence">{i.evidence}</p>
          <p className="pline__fix">{i.fix}</p>
        </div>
      ))}
      <p className="pline__by">
        <AgentSign agent="devil" />
        Devil&apos;s Advocate, check {round}
      </p>
    </div>
  );
}

type PlacedCheck = LineCheck & { checkId: string };

/** Checks that measure one line's figure per guest get placed on that line, with the scale they were judged on. */
function checksOnLines(issues: Issue[], draft: BudgetDraft, ctx: PlanContext, guests: number, currency: string, round: number): Record<string, PlacedCheck> {
  const out: Record<string, PlacedCheck> = {};
  const perGuest = (n: number) =>
    `${new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0, notation: n >= 100000 ? "compact" : "standard" }).format(n)} a guest`;
  for (const i of issues) {
    const category = i.checkId === "budget.cateringFloor" ? "catering" : i.checkId === "budget.venueFloor" ? "venue" : undefined;
    const need = category === "catering" ? ctx.cateringBand.min : category === "venue" ? ctx.venueMinPerGuest : 0;
    const line = category && draft.lines.find((l) => l.category === category);
    if (!line || !need || guests <= 0 || out[line.category]) continue;
    out[line.category] = { checkId: i.checkId, mine: line.amount / guests, need, format: perGuest, evidence: i.evidence, fix: i.fix, round };
  }
  return out;
}

function BudgetBody({
  draft,
  old,
  budget,
  currency,
  compact,
  checks,
  held,
}: {
  draft: BudgetDraft;
  old?: BudgetDraft;
  budget: number;
  currency: string;
  compact?: boolean;
  checks: Record<string, LineCheck>;
  /** The board is sent back, even when no check sits on a single line: the total stops saying it adds up. */
  held?: boolean;
}) {
  const before = new Map(old?.lines.map((l) => [l.category, l.amount]));
  const lines: LedgerLine[] = draft.lines.map((l) => {
    const was = before.get(l.category);
    return {
      key: l.category,
      label: l.label,
      detail: compact ? undefined : l.note || undefined,
      amount: l.amount,
      was: old && was !== l.amount ? (was ?? 0) : undefined,
      check: checks[l.category],
    };
  });
  // A line held by the check comes first, so the figure under dispute and its scale open at the top of the board.
  if (!compact)
    return <Ledger lines={[...lines.filter((l) => l.check), ...lines.filter((l) => !l.check)]} budget={budget} currency={currency} caption="Budget lines" held={held || undefined} />;
  const changed = lines.filter((l) => l.was !== undefined);
  const few = (changed.length ? changed : lines).slice(0, 3);
  const rest = draft.lines.length - few.length;
  return (
    <div role="table" aria-label="Budget lines">
      {few.map((l) => (
        <PlanLine key={l.key} label={l.label} figure={money(l.amount, currency)} was={l.was !== undefined ? money(l.was, currency) : undefined} />
      ))}
      <PlanLine label={rest > 0 ? `Total of all ${draft.lines.length} lines` : "Total"} figure={money(draft.total, currency)} total />
    </div>
  );
}

function ScheduleBody({ draft, old, compact }: { draft: ScheduleDraft; old?: ScheduleDraft; compact?: boolean }) {
  const before = new Map(old?.blocks.map((b) => [b.title, `${b.start}–${b.end}`]));
  const blocks = compact ? draft.blocks.slice(0, 4) : draft.blocks;
  return (
    <>
      <div role="table" aria-label="Schedule of the day">
        {blocks.map((b) => {
          const now = `${b.start}–${b.end}`;
          const was = before.get(b.title);
          return (
            <PlanLine
              key={b.id}
              label={b.title}
              detail={compact ? undefined : old && !was ? `${b.owner}, added in this revision` : b.owner}
              figure={now}
              was={old && was && was !== now ? was : undefined}
            />
          );
        })}
      </div>
      {compact && draft.blocks.length > blocks.length && <p className="ws-more">and {draft.blocks.length - blocks.length} more blocks</p>}
    </>
  );
}

function ChecklistBody({ draft, old, today, compact }: { draft: ChecklistDraft; old?: ChecklistDraft; today: string; compact?: boolean }) {
  const tasks = compact ? draft.tasks.slice(0, 3) : draft.tasks.slice(0, 8);
  const before = new Map(old?.tasks.map((t) => [t.title, t.due]));
  return (
    <>
      <ul aria-label="Checklist">
        {tasks.map((t) => {
          const was = before.get(t.title);
          const moved = old && was && was !== t.due ? `, moved from ${formatDay(was, false)}` : "";
          return <TaskItem key={t.id} title={t.title} who={t.owner} due={formatDay(t.due, false)} left={fromToday(today, t.due) + moved} rush={t.rush} />;
        })}
      </ul>
      {draft.tasks.length > tasks.length && <p className="ws-more">and {draft.tasks.length - tasks.length} more tasks</p>}
    </>
  );
}
