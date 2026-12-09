import type { Draft, ItemId, ItemState } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import { money } from "@/lib/context";
import { formatDay, toMinutes } from "@/lib/tools/dates";

const TITLE: Record<ItemId, string> = { budget: "Budget split", schedule: "Run of show", checklist: "Checklist" };
const STATE: Partial<Record<ItemState, string>> = {
  in_progress: "being drafted",
  in_review: "in review",
  sent_back: "sent back",
  approved: "approved",
  escalated: "needs you",
};

function Body({ draft, currency, today }: { draft: Draft; currency: string; today: string }) {
  if (draft.kind === "budget") {
    const sum = draft.lines.reduce((s, l) => s + l.amount, 0);
    const off = sum !== draft.total;
    return (
      <>
        <p className={off ? "draft-flag" : "draft-ok"}>
          Lines add up to {money(sum, currency)} of {money(draft.total, currency)}
        </p>
        <ul className="draft-rows">
          {draft.lines.slice(0, 8).map((l) => (
            <li key={l.category}>
              <span>{l.label}</span>
              <span>{money(l.amount, currency)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (draft.kind === "schedule") {
    const seq = draft.blocks.filter((b) => b.kind !== "kids");
    return (
      <ul className="draft-rows">
        {seq.slice(0, 9).map((b, i) => {
          const clash = i > 0 && toMinutes(b.start) < toMinutes(seq[i - 1].end);
          return (
            <li key={b.id} className={clash ? "draft-flag" : undefined}>
              <span>
                {b.start}–{b.end}
              </span>
              <span>
                {b.title}
                {clash ? " (overlaps)" : ""}
              </span>
            </li>
          );
        })}
      </ul>
    );
  }
  const overdue = draft.tasks.filter((t) => t.due < today).length;
  return (
    <>
      <p className={overdue ? "draft-flag" : "draft-ok"}>
        {draft.tasks.length} tasks{overdue ? `, ${overdue} due before today` : ", none overdue"}
      </p>
      <ul className="draft-rows">
        {draft.tasks.slice(0, 6).map((t) => (
          <li key={t.id} className={t.due < today ? "draft-flag" : undefined}>
            <span>{formatDay(t.due, false)}</span>
            <span>{t.title}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Workhorse's latest drafts while Devil's Advocate is still reviewing them. */
export function DraftPreview({ run }: { run: RunState }) {
  const ids = (["budget", "schedule", "checklist"] as const).filter((id) => run.drafts[id]);
  if (!ids.length || !run.brief) return null;
  const { currency, today } = run.brief.context;
  return (
    <section className="drafts" aria-labelledby="drafts-title">
      <h3 id="drafts-title">Workhorse&apos;s drafts on the table</h3>
      <div className="draft-grid">
        {ids.map((id) => {
          const d = run.drafts[id]!;
          const state = run.states[id]?.state;
          return (
            <article key={id} className={`draft draft-${state ?? "queued"}`}>
              <h4>
                {TITLE[id]}
                <span>
                  round {d.round}
                  {state && STATE[state] ? `, ${STATE[state]}` : ""}
                </span>
              </h4>
              <Body draft={d.draft} currency={currency} today={today} />
            </article>
          );
        })}
      </div>
    </section>
  );
}
