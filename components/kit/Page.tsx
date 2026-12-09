import type { ReactNode } from "react";
import { AgentSign, AGENT, type AgentId } from "./Agent";
import { Call, type CallKind } from "./Call";

/**
 * A page is one part of the plan (budget, day schedule, checklist) on paper stock.
 * Its stock follows the production order for revised script pages:
 * first draft White, then Blue, Pink, Yellow, Green. A revised page keeps the earlier ones
 * underneath, offset at the top edge, so the number of rounds is seen before it is read.
 * Nothing is ever laid over a page: its states are changes of the page itself.
 */
export type Stock = "white" | "blue" | "pink" | "yellow" | "green";
const ORDER: Stock[] = ["white", "blue", "pink", "yellow", "green"];
const STOCK_NAME: Record<Stock, string> = { white: "White", blue: "Blue", pink: "Pink", yellow: "Yellow", green: "Green" };

/** round 1 = first draft. */
export function stockForRound(round: number): Stock {
  return ORDER[Math.min(Math.max(round, 1), ORDER.length) - 1];
}

export function revisionLabel(round: number): string {
  if (round <= 1) return "First draft";
  const n = round - 1;
  return `${STOCK_NAME[stockForRound(round)]} pages, revised ${n === 1 ? "once" : n === 2 ? "twice" : `${n} times`}`;
}

export type PageState = "queued" | "drafting" | "standby" | "hold" | "go";

export interface PageProps {
  title: string;
  /** 1 = first draft. Sets stock and the sheets underneath. */
  round?: number;
  state: PageState;
  owner?: AgentId;
  /** Call word override, e.g. "Approved after 1 return". */
  callWord?: string;
  children?: ReactNode;
  /** Play the arrival of a replaced page (a new revision) once. */
  arrive?: boolean;
  headingLevel?: 2 | 3;
  className?: string;
}

const CALL: Record<PageState, CallKind> = { queued: "queued", drafting: "drafting", standby: "standby", hold: "hold", go: "go" };

export function Page({ title, round = 1, state, owner, callWord, children, arrive, headingLevel = 3, className }: PageProps) {
  const stock = stockForRound(round);
  const H = headingLevel === 2 ? "h2" : "h3";
  const under = state === "queued" ? [] : ORDER.slice(0, Math.min(round, ORDER.length) - 1).slice(-2);
  return (
    <div className={["pagestack", `pagestack--${state}`, className].filter(Boolean).join(" ")}>
      {under.map((s, i) => (
        <span key={s} className={`page__under page__under--${under.length - i}`} style={{ background: `var(--paper-${s})` }} aria-hidden="true" />
      ))}
      <article className={["page", "paper", `page--${state}`, arrive && "page--arrive"].filter(Boolean).join(" ")} data-stock={stock}>
        <header className="page__head">
          <div>
            <H className="page__title">{title}</H>
            <p className="page__rev">{state === "queued" ? "Not started" : revisionLabel(round)}</p>
            {owner && (
              <p className="page__owner">
                <AgentSign agent={owner} />
                {AGENT[owner].name}
              </p>
            )}
          </div>
          <Call kind={CALL[state]} word={callWord} />
        </header>
        {children && <div className="page__body">{children}</div>}
      </article>
    </div>
  );
}

/** Devil's Advocate's check of one figure: where it sits against what events like this one need. */
export interface LineCheck {
  /** The figure as a number on the scale, e.g. 14 ($ a guest). */
  mine: number;
  /** The least that holds, e.g. 35. */
  need: number;
  /** Right end of the scale. Defaults to need × 1.6. */
  max?: number;
  /** Formats a scale value, e.g. (n) => `$${n} a guest`. */
  format: (n: number) => string;
  /** The evidence in a sentence, numbers in <strong>. */
  evidence: ReactNode;
  fix?: ReactNode;
  round?: number;
}

/**
 * A plan line on a page: label left, figure right, the margin mark far right.
 * check: Devil's Advocate held this figure. The line opens in place and shows the check
 *   as a scale (your figure against the least that holds), the evidence and the fix.
 * was: the old figure after a revision, struck through above the new one, with the revision asterisk.
 * Put lines inside an element with role="table".
 */
export function PlanLine({
  label,
  detail,
  figure,
  was,
  check,
  total,
}: {
  label: ReactNode;
  detail?: ReactNode;
  figure: ReactNode;
  was?: ReactNode;
  check?: LineCheck;
  total?: boolean;
}) {
  const cls = ["pline", check && "pline--held", total && "pline--total"].filter(Boolean).join(" ");
  return (
    <div className={cls} role="row">
      <span className="pline__label" role="rowheader">
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <span className="pline__figure" role="cell">
        {was && (
          <span className="pline__was">
            <span className="sr-only">was </span>
            {was}
          </span>
        )}
        {figure}
        {check && <span className="sr-only"> (sent back)</span>}
      </span>
      <span className="pline__mark" role="cell" aria-label={was ? "changed in this revision" : undefined}>
        {was ? "*" : ""}
      </span>
      {check && <CheckRow check={check} />}
    </div>
  );
}

function CheckRow({ check }: { check: LineCheck }) {
  const max = check.max ?? Math.ceil(check.need * 1.6);
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <div className="pline__check" role="cell">
      <div className="scale" aria-hidden="true">
        <span className="scale__track" />
        <span className="scale__ok" style={{ left: pct(check.need) }} />
        <span className="scale__need" style={{ left: pct(check.need) }} />
        <span className="scale__lab scale__lab--need" style={{ left: pct(check.need) }}>
          at least {check.format(check.need)}
        </span>
        <span className="scale__mine" style={{ left: pct(check.mine) }} />
        <span className="scale__lab scale__lab--mine" style={{ left: `max(${pct(check.mine)}, 3.2em)` }}>
          {check.format(check.mine)}
        </span>
      </div>
      <p className="pline__evidence">{check.evidence}</p>
      {check.fix && <p className="pline__fix">{check.fix}</p>}
      <p className="pline__by">
        <AgentSign agent="devil" />
        Devil&apos;s Advocate{check.round ? `, check ${check.round}` : ""}
      </p>
    </div>
  );
}

/** Kept for builders: a desk note with a title instead of a part name. Render inside <ol>. */
export function NoteSlip({ title, evidence, fix }: { title: string; evidence: ReactNode; fix?: ReactNode; round?: number }) {
  return (
    <li className="note">
      <Call kind="hold" word={title} />
      <p className="note__evidence">{evidence}</p>
      {fix && <p className="note__fix">{fix}</p>}
    </li>
  );
}

/** One of Devil's Advocate's notes in the desk list (all notes of a run). Render inside <ol>. */
export function Note({ part, evidence, fix, fixed }: { part: string; evidence: ReactNode; fix?: ReactNode; fixed?: boolean }) {
  return (
    <li className={`note${fixed ? " note--fixed" : ""}`}>
      <Call kind={fixed ? "go" : "hold"} word={fixed ? `${part}: fixed` : `${part}: sent back`} />
      <p className="note__evidence">{evidence}</p>
      {fix && <p className="note__fix">{fix}</p>}
    </li>
  );
}
