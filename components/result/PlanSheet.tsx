"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ModePlate, Page } from "@/components/kit";
import { money } from "@/lib/context";
import type { Curveball } from "@/lib/agents/mastermind";
import type { PlanResult } from "@/lib/domain";
import { CURVEBALL_MENU } from "@/lib/curveballs";
import { changeRequest, streamPlan } from "@/lib/client/api";
import { formatDay } from "@/lib/tools/dates";
import { BudgetPart, ChecklistPart, ChecksPart, DayPart, DayTapePart, HoldPart } from "./parts";
import { changeSet, dayTape, downloadIcs, eventName, sheetSay, shareUrl, type ChangeSet } from "./model";
import "./result.css";

export interface PlanSheetProps {
  result: PlanResult;
  /** The plan before the last change. When given, the sheet says what changed and marks it. */
  before?: PlanResult;
  /**
   * The workspace runs a change itself (so the agents are seen working) and passes the new
   * result with `before`. Without it, the sheet runs the change on its own (the share page).
   */
  onCurveball?: (ball: Curveball, label: string) => void;
  /** The workspace's re-plan is running. */
  changing?: boolean;
  /** Go back to the plan before the change (workspace mode). */
  onRestore?: () => void;
  /**
   * Show the event's name at the top of the sheet. The workspace already names the event in its own
   * header and passes `false`; the name then stays only for screen readers, as the sheet's label.
   */
  showTitle?: boolean;
}

const ITEM_WORD = { budget: "Budget", schedule: "The day", checklist: "Checklist" } as const;

/**
 * The plan a person takes away. The total and the day laid along the venue's hours lead;
 * anything still waiting on the person or failing a check stands above the approved parts;
 * then the budget, the day and the checklist as boards, and what was checked.
 */
export function PlanSheet({ result, before, onCurveball, changing, onRestore, showTitle = true }: PlanSheetProps) {
  const own = !onCurveball;
  // Every version of the plan on this sheet, oldest first; the last one is shown.
  const [stack, setStack] = useState<PlanResult[]>([result]);
  const [run, setRun] = useState<{ label: string; line: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  // A new result from the parent replaces what the sheet holds.
  const [seen, setSeen] = useState(result);
  if (own && seen !== result) {
    setSeen(result);
    setStack([result]);
  }

  const r = own ? stack[stack.length - 1] : result;
  const change = own
    ? stack.reduce<ChangeSet | undefined>((acc, next, i) => (i === 0 ? undefined : changeSet(stack[i - 1], next, acc)), undefined)
    : changeSet(before, result);
  const busy = own ? run !== null : !!changing;

  // When a change lands, take the person to what changed (the buttons may be far below on a phone).
  const diffRef = useRef<HTMLHeadingElement>(null);
  const shown = useRef(r);
  useEffect(() => {
    if (shown.current === r) return;
    shown.current = r;
    const h = diffRef.current;
    if (!h) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    h.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    h.focus({ preventScroll: true });
  }, [r]);

  const cur = r.input.currency;
  const sum = Math.round(r.budget.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const tape = dayTape(r);
  const say = sheetSay(r, tape);

  async function applyChange(ball: Curveball, label: string) {
    if (busy) return;
    setError("");
    if (!own) return onCurveball?.(ball, label);
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setRun({ label, line: "Mastermind is reading the change." });
    let next: PlanResult | undefined;
    let failed = "";
    const out = await streamPlan(
      changeRequest(r, ball),
      (ev) => {
        if (ev.t === "log") setRun({ label, line: ev.text });
        if (ev.t === "result") next = ev.result;
        if (ev.t === "error") failed = ev.message;
      },
      c.signal,
    );
    setRun(null);
    if (!out.ok) {
      if (out.kind !== "aborted") setError(`${out.error} Your plan below has not changed.`);
      return;
    }
    if (failed || !next) {
      setError(`${failed || "The re-plan stopped before it finished."} Your plan below has not changed.`);
      return;
    }
    const done = next;
    setStack((s) => [...s, done]);
  }

  function restore() {
    if (own) setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
    else onRestore?.();
  }

  async function copyLink() {
    const url = shareUrl(r, window.location.origin);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link to the plan", url);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2400);
  }

  const name = eventName(r);
  const facts = [
    { k: "Date", v: formatDay(r.input.date) },
    { k: "Starts", v: r.input.startTime },
    { k: "Guests", v: String(r.input.guests) },
    ...(r.input.city ? [{ k: "Where", v: r.input.city }] : []),
  ];
  const held = r.escalations.length > 0 || r.openIssues.some((i) => i.severity === "blocker");

  return (
    <article className="rs" aria-labelledby="rs-title">
      <header className={`rs-top${showTitle ? "" : " rs-top--untitled"}`}>
        <h2 id="rs-title" className={showTitle ? "rs-title display" : "sr-only"}>
          {name}
        </h2>
        <dl className="rs-facts">
          {facts.map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
        <p className="rs-total display">{money(sum, cur)}</p>
        <p className={`rs-say rs-say--${say.kind}`}>{say.text}</p>
        <div className="rs-actions" role="group" aria-label="Take the plan with you">
          <Button variant="primary" onClick={() => downloadIcs(r)}>
            Add to my calendar
          </Button>
          <Button variant="secondary" onClick={copyLink} aria-live="polite">
            {copied ? "Link copied" : "Copy the plan link"}
          </Button>
          <Button variant="quiet" onClick={() => window.print()}>
            Print
          </Button>
        </div>
        <ModePlate mode={r.mode} detail="sums, dates and the day by code" />
      </header>

      {tape && <DayTapePart tape={tape} />}

      {change && (
        <section className="rs-diff" aria-labelledby="rs-diff-h">
          <div className="rs-diff__head">
            <h3 id="rs-diff-h" className="rs-h" ref={diffRef} tabIndex={-1}>
              What changed
            </h3>
            <Button variant="quiet" onClick={restore}>
              Go back to the plan before
            </Button>
          </div>
          {change.note && <p className="rs-diff__note">{change.note}</p>}
          {change.changes.length ? (
            <div className="rs-diff__cols">
              {(["budget", "schedule", "checklist"] as const).map((item) => {
                const list = change.changes.filter((c) => c.item === item);
                if (!list.length) return null;
                return (
                  <div key={item} className="rs-diff__col">
                    <h4 className="rs-sub">{ITEM_WORD[item]}</h4>
                    <ul>
                      {list.map((c) => (
                        <li key={c.text} className={`rs-diff__line rs-diff__line--${c.kind}`}>
                          {c.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rs-diff__note">The agents checked the plan against the change and nothing in it had to move.</p>
          )}
        </section>
      )}

      {held && (
        <div className="rs-open">
          {r.escalations.map((e) => (
            <Page key={e.question} title={e.question} state="yours" owner="mastermind" className="rs-decide">
              <p className="rs-decide__d">{e.detail}</p>
              <div className="rs-opts">
                {e.options.map((o) => (
                  <Button
                    key={o.label}
                    variant="secondary"
                    pending={busy && run?.label === o.label}
                    aria-disabled={busy || undefined}
                    onClick={() => applyChange({ kind: "decision", label: o.label, patch: o.patch }, o.label)}
                  >
                    {o.label}
                  </Button>
                ))}
              </div>
            </Page>
          ))}
          <HoldPart r={r} />
        </div>
      )}

      <section className="rs-whatif" aria-labelledby="rs-whatif-h">
        <h3 id="rs-whatif-h" className="rs-whatif__h">
          Rehearse a change
        </h3>
        <div className="rs-opts">
          {CURVEBALL_MENU.map((c) => (
            <Button
              key={c.label}
              variant="secondary"
              pending={busy && (run?.label === c.label || (!own && changing))}
              aria-disabled={busy || undefined}
              onClick={() => applyChange(c.ball, c.label)}
            >
              {c.label}
            </Button>
          ))}
        </div>
        <p className="rs-whatif__status" aria-live="polite">
          {run ? `${run.label}. ${run.line}` : error}
        </p>
      </section>

      <div className="rs-boards">
        <div className="rs-boards__budget">
          <BudgetPart r={r} change={change} />
        </div>
        <div className="rs-boards__side">
          <DayPart r={r} change={change} />
        </div>
        <div className="rs-boards__check">
          <ChecklistPart r={r} change={change} />
        </div>
      </div>

      <ChecksPart r={r} />
    </article>
  );
}
