import type { ReactNode } from "react";
import { AgentSign, AGENT, type AgentId } from "./Agent";
import { Call, type CallKind } from "./Call";
import { Reason, type WhyLike } from "./Reason";

/**
 * A part of the plan (budget, the day, checklist) is a board on the bench with a measuring tape
 * lying across its top edge. The board's right edge is the part's limit. The state is what the tape
 * does, plus the word:
 * queued: the tape is not pulled (dashed path), drafting: the blade runs out and back,
 * standby: pulled close to the edge while a pencil runs along it, hold: it runs past the edge onto
 * the mat and the overflow is red, go: it ends short of the edge, yours: it stops against the edge and waits.
 * `fill` gives the real share of the limit (spent / budget, day length / venue hours) for the length.
 * Earlier rounds are pencil risks across the head of the tape, one per earlier measurement.
 * Nothing is ever laid over a part: its states are changes of the part itself.
 * Keep `overflow: visible` on whatever holds a Page, so the tape can cross the board's edges.
 */

/** Kept for screens built on the first kit. Every round now shares one surface. */
export type Stock = "white" | "blue" | "pink" | "yellow" | "green";
const ORDER: Stock[] = ["white", "blue", "pink", "yellow", "green"];

/** round 1 = first draft. */
export function stockForRound(round: number): Stock {
  return ORDER[Math.min(Math.max(round, 1), ORDER.length) - 1];
}

/** How many times the part has been measured: "First draft", "Redone once after a check", ... */
export function revisionLabel(round: number): string {
  if (round <= 1) return "First draft";
  const n = round - 1;
  return `Redone ${n === 1 ? "once" : n === 2 ? "twice" : `${n} times`} after a check`;
}

export type PageState = "queued" | "drafting" | "standby" | "hold" | "go" | "yours";

export interface PageProps {
  title: string;
  /** 1 = first draft. Earlier rounds show as pencil marks on the tape. */
  round?: number;
  state: PageState;
  owner?: AgentId;
  /** Call word override, e.g. "Approved after 1 return". */
  callWord?: string;
  children?: ReactNode;
  /** Play the arrival of a redone part once. */
  arrive?: boolean;
  headingLevel?: 2 | 3;
  /**
   * How much of its limit this part uses, from the real numbers (budget spent / budget, day length / venue hours).
   * Sets the length of the tape on the board's top edge; the board's right edge is the limit.
   * Without it the tape takes the state's resting length. A held part always runs past the edge.
   */
  fill?: number;
  className?: string;
}

const CALL: Record<PageState, CallKind> = { queued: "queued", drafting: "drafting", standby: "standby", hold: "hold", go: "go", yours: "yours" };

export function Page({ title, round = 1, state, owner, callWord, children, arrive, headingLevel = 3, fill, className }: PageProps) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const marks = state === "queued" ? 0 : Math.min(Math.max(round - 1, 0), 6);
  const len =
    fill !== undefined && state !== "hold" && state !== "queued" ? { ["--tape-len" as string]: Math.min(Math.max(fill, 0.04), 1).toFixed(3) } : undefined;
  return (
    <div className={["pagestack", `pagestack--${state}`, className].filter(Boolean).join(" ")} style={len}>
      <article className={["page", `page--${state}`, arrive && "page--arrive"].filter(Boolean).join(" ")} data-stock={stockForRound(round)}>
        <span className="page__tape" aria-hidden="true" />
        {marks > 0 && (
          <span className="page__marks" aria-hidden="true">
            {Array.from({ length: marks }, (_, i) => (
              <span key={i} />
            ))}
          </span>
        )}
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
 * A plan line: label at the left edge, figure at the right, the revision tick in the margin.
 * check: Devil's Advocate held this figure. The line opens in place and shows a short tape
 *   (your figure against the least that holds), the evidence and the fix.
 * was: the old figure after a revision, struck through above the new one.
 * why: "Why?" under the line, which agent decided it and why.
 * Put lines inside an element with role="table".
 */
export function PlanLine({
  label,
  detail,
  figure,
  was,
  check,
  total,
  why,
}: {
  label: ReactNode;
  detail?: ReactNode;
  figure: ReactNode;
  was?: ReactNode;
  check?: LineCheck;
  total?: boolean;
  why?: WhyLike;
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
      {why && (
        <span className="pline__reason" role="cell">
          <Reason why={why} about={typeof label === "string" ? label : undefined} />
        </span>
      )}
    </div>
  );
}

function CheckRow({ check }: { check: LineCheck }) {
  const max = check.max ?? Math.ceil(check.need * 1.6);
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <div className="pline__check" role="cell">
      <div className="scale" aria-hidden="true" style={{ ["--mine" as string]: pct(check.mine) }}>
        <span className="scale__track" />
        <span className="scale__ok" style={{ left: pct(check.need) }} />
        <span className="scale__mine" />
        <span className="scale__need" style={{ left: pct(check.need) }} />
        <span className="scale__lab scale__lab--need" style={{ left: pct(check.need) }}>
          at least {check.format(check.need)}
        </span>
        <span className="scale__lab scale__lab--mine" style={{ left: `max(${pct(check.mine)}, 5em)` }}>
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

/** A desk note with a title instead of a part name. Render inside <ol>. */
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
