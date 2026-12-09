"use client";

import { useMemo, useState } from "react";
import type { PlanResult, Why } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import type { Curveball } from "@/lib/agents/mastermind";
import { CURVEBALL_MENU } from "@/lib/curveballs";
import { diffPlans } from "@/lib/diff";
import { toIcs, toMarkdown } from "@/lib/export";
import { money } from "@/lib/context";
import { PROFILES } from "@/lib/profiles";
import { daysBetween, formatDay, toMinutes } from "@/lib/tools/dates";
import { AGENT_NAME } from "./AgentMark";
import { DraftPreview } from "./DraftPreview";

interface Props {
  run: RunState;
  previous?: PlanResult;
  onCurveball: (c: Curveball) => void;
  onShare: () => void;
  shareNote: string;
  busy: boolean;
}

function WhyNote({ why }: { why: Why }) {
  return (
    <details className="why">
      <summary>Why?</summary>
      <p>
        <strong>{AGENT_NAME[why.agent]}:</strong> {why.reason}
      </p>
    </details>
  );
}

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SEGMENT_COLORS = ["#c8381f", "#1f6f63", "#d98e1e", "#3c5a8a", "#8a4b2a", "#5e7d3a", "#9b3f63", "#2f7f9a", "#7a6a2a", "#4d4d7a", "#a3542e", "#3f7a5c", "#6b4a8a", "#8a7a5c", "#56635c"];

export function PlanSheet({ run, previous, onCurveball, onShare, shareNote, busy }: Props) {
  const r = run.result;
  const [marks, setMarks] = useState(true);
  const storageKey = r ? `dryrun:${r.input.eventType}:${r.input.date}:${r.input.title}` : "";
  const [store, setStore] = useState<{ key: string; map: Record<string, boolean> }>({ key: "", map: {} });
  if (store.key !== storageKey) setStore({ key: storageKey, map: readDone(storageKey) });
  const done = store.map;

  const toggle = (title: string) => {
    const next = { ...done, [title]: !done[title] };
    setStore({ key: storageKey, map: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* private mode: keep it in memory */
    }
  };

  const changes = useMemo(() => (r && previous ? diffPlans(previous, r, r.input.currency) : []), [r, previous]);

  const reading = run.brief ? (
    <details className="reading" open>
      <summary>How Mastermind read your brief</summary>
      <dl>
        {run.brief.decisions.map((d) => (
          <div key={d.id}>
            <dt>{d.topic}</dt>
            <dd>{d.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  ) : null;

  if (!r) {
    const latest = [...run.lines].reverse().find((l) => l.verdict && l.verdict.outcome !== "approved");
    return (
      <section className="sheet sheet-empty" aria-labelledby="sheet-title">
        <div className="clip" aria-hidden="true" />
        <h2 id="sheet-title">The plan</h2>
        <p className="sheet-wait">{run.status === "error" ? run.error : "The plan lands here once Devil's Advocate has checked every piece."}</p>
        {latest?.verdict ? (
          <div className="redpen">
            <p className="redpen-head">
              Devil&apos;s Advocate, round {latest.round}: {latest.text}
            </p>
            <ul>
              {latest.verdict.issues
                .filter((i) => i.severity === "blocker")
                .map((i, n) => (
                  <li key={n}>
                    <strong>{i.title}.</strong> {i.evidence}
                  </li>
                ))}
            </ul>
          </div>
        ) : null}
        <DraftPreview run={run} />
        {reading}
      </section>
    );
  }

  const cur = r.input.currency;
  const name = r.input.title || PROFILES[r.input.eventType].label;
  const daysLeft = daysBetween(r.brief.context.today, r.input.date);
  const first = r.firstDrafts;
  const sentBack = r.verdicts.filter((v) => v.outcome === "sent_back");
  const fixes = sentBack.reduce((s, v) => s + v.issues.filter((i) => i.severity === "blocker").length, 0);
  const total = r.budget.lines.reduce((s, l) => s + l.amount, 0);
  const oldAmount = (cat: string) => first.budget?.lines.find((l) => l.category === cat)?.amount;
  const oldBlock = (title: string) => first.schedule?.blocks.find((b) => b.title === title);
  const oldTask = (title: string) => first.checklist?.tasks.find((t) => t.title === title);
  const markLabel = previous ? "Show what changed" : "Show Devil's Advocate's corrections";
  const blockers = r.openIssues.filter((i) => i.severity === "blocker");
  const risks = r.openIssues.filter((i) => i.severity === "warning");
  const seq = r.schedule.blocks.filter((b) => b.kind !== "kids");
  const kids = r.schedule.blocks.filter((b) => b.kind === "kids");
  const doneCount = r.checklist.tasks.filter((t) => done[t.title]).length;

  return (
    <section className="sheet" aria-labelledby="sheet-title">
      <div className="clip" aria-hidden="true" />
      <header className="sheet-head">
        <div>
          <h2 id="sheet-title">{name}</h2>
          <p className="sheet-facts">
            <span>{formatDay(r.input.date)}</span>
            <span>{r.input.guests} guests</span>
            <span>{money(r.input.budget, cur)}</span>
            {r.input.city ? <span>{r.input.city}</span> : null}
          </p>
        </div>
        <div className="health" aria-label={`Plan health ${r.health} out of 100`}>
          <p className="health-num">
            {r.health}
            <span>/100</span>
          </p>
          <p className="health-caption">
            Plan health after {r.rounds} review round{r.rounds === 1 ? "" : "s"}
            {fixes > 0 ? ` and ${fixes} fixes` : ""}. {daysLeft} days to go.
          </p>
        </div>
      </header>

      {r.changeNote ? <p className="change-note">{r.changeNote}</p> : null}

      {run.escalations.length > 0 ? (
        <section className="decide" aria-labelledby="decide-title">
          <h3 id="decide-title">Needs your decision</h3>
          {run.escalations.map((e, n) => (
            <article key={n} className="decide-card">
              <h4>{e.question}</h4>
              <p>{e.detail}</p>
              {e.options.length ? (
                <div className="decide-options">
                  {e.options.map((o) => (
                    <button key={o.label} type="button" disabled={busy} onClick={() => onCurveball({ kind: "decision", label: o.label, patch: o.patch })}>
                      {o.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}

      {changes.length > 0 ? (
        <section className="changes" aria-labelledby="changes-title">
          <h3 id="changes-title">What changed</h3>
          <ul>
            {changes.map((c, n) => (
              <li key={n} className={`change change-${c.kind}`}>
                <span className="change-item">{c.item}</span> {c.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {reading}

      <div className="sheet-tools">
        <label className="check check-marks">
          <input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />
          <span>{markLabel}</span>
        </label>
      </div>

      <section className="part" aria-labelledby="schedule-title">
        <h3 id="schedule-title">Run of show</h3>
        <ol className="timeline">
          {seq.map((b) => {
            const o = oldBlock(b.title);
            const moved = marks && o && (o.start !== b.start || o.end !== b.end);
            const added = marks && first.schedule && !o;
            const parallel = kids.filter((k) => toMinutes(k.start) >= toMinutes(b.start) && toMinutes(k.start) < toMinutes(b.end));
            return (
              <li key={b.id} className={`slot slot-${b.kind}`}>
                <p className="slot-time">
                  {moved ? (
                    <del>
                      {o.start}–{o.end}
                    </del>
                  ) : null}
                  <span>
                    {b.start}–{b.end}
                  </span>
                </p>
                <div className="slot-body">
                  <p className="slot-title">
                    {b.title}
                    {added ? <ins className="pen-note">added in review</ins> : null}
                  </p>
                  <p className="slot-owner">{b.owner}</p>
                  {b.note ? <p className="slot-note">{b.note}</p> : null}
                  {parallel.map((k) => (
                    <p key={k.id} className="slot-parallel">
                      Alongside, {k.start}–{k.end}: {k.title} ({k.owner})
                      {marks && first.schedule && !oldBlock(k.title) ? <ins className="pen-note">added in review</ins> : null}
                    </p>
                  ))}
                  <WhyNote why={b.why} />
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="part" aria-labelledby="budget-title">
        <h3 id="budget-title">Budget split</h3>
        <div className="bar" aria-hidden="true">
          {r.budget.lines.map((l, i) => (
            <span key={l.category} style={{ width: `${(l.amount / total) * 100}%`, background: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }} title={`${l.label}: ${money(l.amount, cur)}`} />
          ))}
        </div>
        <table className="ledger">
          <caption className="sr-only">Budget lines with amount, share of the total and amount per guest</caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col" className="num">
                Amount
              </th>
              <th scope="col" className="num">
                Share
              </th>
              <th scope="col" className="num">
                Per guest
              </th>
            </tr>
          </thead>
          <tbody>
            {r.budget.lines.map((l, i) => {
              const o = oldAmount(l.category);
              const changed = marks && first.budget && o !== l.amount;
              return (
                <tr key={l.category}>
                  <th scope="row">
                    <span className="swatch" style={{ background: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }} aria-hidden="true" />
                    {l.label}
                    {l.note ? <span className="ledger-note">{l.note}</span> : null}
                    <WhyNote why={l.why} />
                  </th>
                  <td className="num">
                    {changed ? <del>{o === undefined ? "none" : money(o, cur)}</del> : null}
                    <span>{money(l.amount, cur)}</span>
                  </td>
                  <td className="num">{((l.amount / r.input.budget) * 100).toFixed(1)}%</td>
                  <td className="num">{money(Math.round((l.amount / r.input.guests) * 100) / 100, cur)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td className="num">{money(total, cur)}</td>
              <td className="num">100%</td>
              <td className="num">{money(Math.round((total / r.input.guests) * 100) / 100, cur)}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      <section className="part" aria-labelledby="checklist-title">
        <div className="part-head">
          <h3 id="checklist-title">Checklist</h3>
          <p className="part-count">
            {doneCount} of {r.checklist.tasks.length} done
          </p>
        </div>
        <ul className="tasks">
          {r.checklist.tasks.map((t) => {
            const o = oldTask(t.title);
            const moved = marks && o && o.due !== t.due;
            const added = marks && first.checklist && !o;
            const left = daysBetween(r.brief.context.today, t.due);
            return (
              <li key={t.id} className={`task ${done[t.title] ? "is-done" : ""}`}>
                <label className="task-check">
                  <input type="checkbox" checked={Boolean(done[t.title])} onChange={() => toggle(t.title)} />
                  <span className="task-title">
                    {t.title}
                    {added ? <ins className="pen-note">added in review</ins> : null}
                  </span>
                </label>
                <p className="task-due">
                  {moved ? <del>{formatDay(o.due, false)}</del> : null}
                  <span>{formatDay(t.due, false)}</span>
                  <span className="task-left">{left <= 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}</span>
                </p>
                <p className="task-owner">
                  {t.owner}
                  {t.rush ? <span className="rush">Rush</span> : null}
                </p>
                <WhyNote why={t.why} />
              </li>
            );
          })}
        </ul>
      </section>

      {r.openIssues.length > 0 ? (
        <section className="part risks" aria-labelledby="risks-title">
          <h3 id="risks-title">{blockers.length ? "Problems and risks left open" : "Risks to keep an eye on"}</h3>
          <ul>
            {[...blockers, ...risks].map((i, n) => (
              <li key={n} className={`risk risk-${i.severity}`}>
                <p className="risk-title">
                  <span className="issue-sev">{i.severity === "blocker" ? "Unresolved" : "Risk"}</span>
                  {i.title}
                </p>
                <p>{i.evidence}</p>
                <p className="risk-fix">{i.fix}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="part curve" aria-labelledby="curve-title">
        <h3 id="curve-title">Throw a curveball</h3>
        <p>Change one thing and the agents re-plan only what it touches. The plan above then shows what moved.</p>
        <div className="curve-options">
          {CURVEBALL_MENU.map((c) => (
            <button key={c.label} type="button" disabled={busy} onClick={() => onCurveball(c.ball)}>
              {c.label}
            </button>
          ))}
        </div>
      </section>

      <section className="part export" aria-labelledby="export-title">
        <h3 id="export-title">Take it with you</h3>
        <div className="export-options">
          <button type="button" onClick={() => download(`${slug(name)}.ics`, "text/calendar", toIcs(r))}>
            Add deadlines to calendar
          </button>
          <button type="button" onClick={() => download(`${slug(name)}.md`, "text/markdown", toMarkdown(r))}>
            Download as Markdown
          </button>
          <button type="button" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" onClick={onShare}>
            Copy share link
          </button>
        </div>
        <p className="share-note" role="status">
          {shareNote}
        </p>
      </section>
    </section>
  );
}

function readDone(key: string): Record<string, boolean> {
  if (!key || typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event-plan";
}
