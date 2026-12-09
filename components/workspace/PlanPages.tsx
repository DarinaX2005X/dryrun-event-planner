"use client";

import { AGENT, AgentSign, Call, Ledger, Page, PlanLine, TaskItem, money, type LedgerLine, type PageState } from "@/components/kit";
import type { BudgetDraft, ChecklistDraft, Draft, Issue, ItemId, ItemState, ScheduleDraft, WorkItem } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import { daysBetween, formatDay } from "@/lib/tools/dates";

const PAGE_STATE: Record<ItemState, PageState> = {
  queued: "queued",
  in_progress: "drafting",
  in_review: "standby",
  sent_back: "hold",
  escalated: "hold",
  approved: "go",
  unchanged: "go",
};

export const PART_NAME: Record<ItemId, string> = { budget: "Budget", schedule: "The day", checklist: "Checklist" };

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

function callWord(state: ItemState, round: number): string | undefined {
  if (state === "escalated") return "Your decision";
  if ((state === "approved" || state === "unchanged") && round > 1) return `Approved after ${round - 1} return${round > 2 ? "s" : ""}`;
  return undefined;
}

export function PartPage({
  item,
  run,
  first,
  today,
  budget,
  currency,
  compact,
}: {
  item: WorkItem;
  run: RunState;
  first?: Draft;
  today: string;
  budget: number;
  currency: string;
  compact?: boolean;
}) {
  const st = run.states[item.id] ?? { state: "queued" as ItemState, round: 0 };
  const draft = run.drafts[item.id];
  const round = Math.max(draft?.round ?? 1, 1);
  const pageState = PAGE_STATE[st.state];
  const held = st.state === "sent_back" || st.state === "escalated";
  const done = st.state === "approved" || st.state === "unchanged";
  // The return stays on the revised page: what was sent back, with its numbers, and that it is now fixed.
  const returned = held ? lastIssues(run, item.id, st.round) : round > 1 ? lastIssues(run, item.id, round - 1).filter((i) => i.severity === "blocker") : [];
  const returnedRound = held ? st.round : round - 1;
  const risks = done ? lastIssues(run, item.id, st.round).filter((i) => i.severity === "warning") : [];
  const blockers = returned.filter((i) => i.severity === "blocker").length;
  const old = round > 1 ? first : undefined;

  return (
    <Page
      key={`${item.id}-${round}`}
      title={PART_NAME[item.id]}
      round={round}
      state={pageState}
      owner={st.state === "in_review" || st.state === "sent_back" ? "devil" : "workhorse"}
      callWord={callWord(st.state, round)}
      arrive={round > 1 && st.state === "in_progress"}
      headingLevel={3}
    >
      {draft ? (
        <>
          {returned.length > 0 && !compact && (
            <Held
              issues={returned}
              round={returnedRound}
              kind={held ? "hold" : done ? "go" : "standby"}
              word={
                held ? `Sent back after check ${returnedRound}` : done ? `Fixed after check ${returnedRound}` : `Fixing what check ${returnedRound} sent back`
              }
            />
          )}
          {draft.draft.kind === "budget" && (
            <BudgetBody draft={draft.draft} old={old as BudgetDraft | undefined} budget={budget} currency={currency} compact={compact} />
          )}
          {draft.draft.kind === "schedule" && <ScheduleBody draft={draft.draft} old={old as ScheduleDraft | undefined} compact={compact} />}
          {draft.draft.kind === "checklist" && <ChecklistBody draft={draft.draft} old={old as ChecklistDraft | undefined} today={today} compact={compact} />}
          {risks.length > 0 && !compact && <Held issues={risks} round={st.round} kind="standby" word="Risks to watch" />}
          {compact && (returned.length > 0 || risks.length > 0) && (
            <p className="ws-more">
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

/** Devil's Advocate's check, opened inside the page under the lines it is about. */
function Held({ issues, round, kind, word }: { issues: Issue[]; round: number; kind: "hold" | "go" | "standby"; word: string }) {
  return (
    <div className="ws-held">
      <Call kind={kind} word={word} />
      {issues.map((i) => (
        <div className="ws-held__item" key={i.checkId + i.title}>
          <p className={`ws-held__title${i.severity === "warning" ? " ws-held__title--warn" : kind === "go" ? " ws-held__title--fixed" : ""}`}>{i.title}</p>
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

function BudgetBody({ draft, old, budget, currency, compact }: { draft: BudgetDraft; old?: BudgetDraft; budget: number; currency: string; compact?: boolean }) {
  const before = new Map(old?.lines.map((l) => [l.category, l.amount]));
  const lines: LedgerLine[] = draft.lines.map((l) => {
    const was = before.get(l.category);
    return {
      key: l.category,
      label: l.label,
      detail: compact ? undefined : l.note || undefined,
      amount: l.amount,
      was: old && was !== l.amount ? (was ?? 0) : undefined,
    };
  });
  if (!compact) return <Ledger lines={lines} budget={budget} currency={currency} />;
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
