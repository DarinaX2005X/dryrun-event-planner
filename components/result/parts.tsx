"use client";

import { useEffect, useState } from "react";
import { AgentSign, Call, Page, PlanLine, RunSheet, TaskItem, money, type RunRow } from "@/components/kit";
import type { Issue, ItemId, PlanResult } from "@/lib/domain";
import { CATEGORY_LABEL } from "@/lib/profiles";
import { daysBetween } from "@/lib/tools/dates";
import { Why } from "./Why";
import { blockAt, fixedIncidents, leftWords, returnsWord, roundsFor, sharePct, shortDay, type ChangeSet } from "./model";

/* ------------------------------------------------------------------ */
/* Budget: the chart of shares and the table that says the same       */
/* ------------------------------------------------------------------ */

export function BudgetPart({ r, change }: { r: PlanResult; change?: ChangeSet }) {
  const cur = r.input.currency;
  const total = r.budget.total;
  const lines = [...r.budget.lines].sort((a, b) => b.amount - a.amount);
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  const rounds = roundsFor(r, "budget", change);
  const top = lines[0]?.amount || 1;
  return (
    <Page
      title="Budget"
      round={rounds}
      state="go"
      owner="workhorse"
      callWord={change?.touched.has("budget") ? "Revised for the change" : returnsWord(rounds)}
      headingLevel={3}
      className="rs-budget"
    >
      <div role="table" aria-label="Budget by category, largest first, with each share of the budget" className="rs-ledger">
        <div role="row" className="rs-ledger__head">
          <span role="columnheader">Where the money goes, with its share</span>
          <span role="columnheader">Amount</span>
          <span role="columnheader">
            <span className="sr-only">Changed</span>
          </span>
        </div>
        {lines.map((l) => {
          const was = change?.budgetWas.get(l.category);
          return (
            <PlanLine
              key={l.category}
              label={
                <>
                  <span className="rs-share-row">
                    <span>{l.label}</span>
                    <span className="rs-share-row__pct display">{sharePct(l.amount, total)}</span>
                  </span>
                  <span className="rs-bar" aria-hidden="true">
                    <span style={{ width: `${(l.amount / top) * 100}%` }} />
                  </span>
                  <small>
                    {l.note ? `${l.note} ` : ""}
                    <Why why={l.why} subject={`for ${l.label}`} />
                  </small>
                </>
              }
              figure={money(l.amount, cur)}
              was={was !== undefined ? money(was, cur) : undefined}
            />
          );
        })}
        <PlanLine label="Total" figure={money(sum, cur)} total />
      </div>
      {change?.changes
        .filter((c) => c.item === "budget" && c.kind !== "changed")
        .map((c) => (
          <p key={c.text} className="rs-change-line">
            {c.text}
          </p>
        ))}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* The day: the run of show as it ran in the final rehearsal          */
/* ------------------------------------------------------------------ */

export function DayPart({ r, change }: { r: PlanResult; change?: ChangeSet }) {
  const { first, final, verdicts } = r.dayRun;
  const last = verdicts[verdicts.length - 1];
  const holds = final.incidents.filter((i) => i.severity === "blocker");
  const holdAt = new Map<string, Issue | (typeof holds)[number]>();
  for (const i of holds) {
    const id = blockAt(final, i.at);
    if (id && !holdAt.has(id)) holdAt.set(id, i);
  }
  const fixed = fixedIncidents(first, final);
  const staffing = r.schedule.staffing ?? final.staffing;
  const m = final.metrics;
  const changed = new Set((change?.changes ?? []).filter((c) => c.item === "schedule").map((c) => c.text.split(":")[0]));

  const rows: RunRow[] = r.schedule.blocks.map((b) => {
    const hold = holdAt.get(b.id);
    return {
      id: b.id,
      start: b.start,
      end: b.end,
      title: changed.has(b.title) ? `${b.title} *` : b.title,
      who: b.owner,
      hold: hold ? `${hold.title}. ${hold.evidence}` : undefined,
      fixed: (
        <>
          <span className="rs-run__note">
            {b.note ? `${b.note} ` : ""}
            <Why why={b.why} subject={`for ${b.title}`} />
          </span>
        </>
      ),
    };
  });

  const held = last?.outcome !== "approved";
  const runs = verdicts.length;
  const word = held
    ? `Still breaks in ${holds.length} place${holds.length === 1 ? "" : "s"}`
    : runs > 1
      ? `Ran without stops on run ${runs}`
      : "Ran without stops";

  return (
    <section className="rs-day" aria-labelledby="rs-day-h">
      <header className="rs-day__head">
        <h3 id="rs-day-h" className="rs-h">
          The day
        </h3>
        <Call kind={held ? "hold" : "go"} word={word} />
      </header>
      <div className="rs-day__body">
        <RunSheet rows={rows} label="The day, block by block" />
        <aside className="rs-day__side" aria-label="How the rehearsal checked the day">
          <div className="rs-staff">
            <h4 className="rs-sub">Staff on the day</h4>
            <dl className="rs-facts">
              <div>
                <dt>Bartenders</dt>
                <dd className="display">{staffing.bartenders}</dd>
              </div>
              <div>
                <dt>Servers</dt>
                <dd className="display">{staffing.servers}</dd>
              </div>
              {staffing.checkin > 0 && (
                <div>
                  <dt>Check-in desks</dt>
                  <dd className="display">{staffing.checkin}</dd>
                </div>
              )}
              {staffing.service !== "plated" && (
                <div>
                  <dt>Serving lines</dt>
                  <dd className="display">{staffing.buffetLines}</dd>
                </div>
              )}
            </dl>
            <Why
              why={staffing.why}
              subject="for the day's staff"
              extra={
                <span className="rs-norms">
                  <span className="rs-norms__h">What the rehearsal measures against</span>
                  {final.norms.map((n) => (
                    <span key={n.label} className="rs-norm">
                      <strong>{n.label}:</strong> {n.value}. <em>{n.source}</em>
                    </span>
                  ))}
                </span>
              }
            />
          </div>
          <div className="rs-measures">
            <h4 className="rs-sub">In the last rehearsal</h4>
            <dl className="rs-facts rs-facts--rows">
              <div>
                <dt>Longest bar wait</dt>
                <dd className="display">{m.peakBarWait} min</dd>
              </div>
              {m.peakCheckinWait > 0 && (
                <div>
                  <dt>Longest wait at the door</dt>
                  <dd className="display">{m.peakCheckinWait} min</dd>
                </div>
              )}
              {m.mealPlanned > 0 && (
                <div>
                  <dt>Meal needs of the time it has</dt>
                  <dd className="display">
                    {m.mealNeeded} of {m.mealPlanned} min
                  </dd>
                </div>
              )}
              <div>
                <dt>Venue empty at</dt>
                <dd className="display">
                  {m.actualFinish}
                  {m.overtimeMinutes > 0 ? ` (+${m.overtimeMinutes} min)` : ""}
                </dd>
              </div>
            </dl>
          </div>
          {fixed.length > 0 && (
            <div className="rs-fixed">
              <h4 className="rs-sub">Where the first run broke, and the fix</h4>
              <ol>
                {fixed.map((i) => (
                  <li key={i.id} className="rs-fixed__item">
                    <span className="rs-fixed__at display">{i.at}</span>
                    <div>
                      <p className="rs-fixed__title">{i.title}</p>
                      <p className="rs-fixed__fix">{i.fix}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Checklist: dated from today, this week first                       */
/* ------------------------------------------------------------------ */

function useDone(key: string) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the browser's saved ticks after hydration
      if (raw) setDone(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* storage may be off; ticks then live for this visit only */
    }
  }, [key]);
  const toggle = (id: string, v: boolean) =>
    setDone((d) => {
      const next = { ...d, [id]: v };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  return [done, toggle] as const;
}

export function ChecklistPart({ r, change }: { r: PlanResult; change?: ChangeSet }) {
  const today = r.brief.context.today;
  const tasks = [...r.checklist.tasks].sort((a, b) => a.due.localeCompare(b.due));
  const week = tasks.filter((t) => daysBetween(today, t.due) <= 6);
  const now = week.length ? week : tasks.slice(0, 3);
  const later = tasks.filter((t) => !now.includes(t));
  const rounds = roundsFor(r, "checklist", change);
  const [done, toggle] = useDone(`dryrun-done-${r.input.date}-${r.input.eventType}`);
  const changed = new Set((change?.changes ?? []).filter((c) => c.item === "checklist").map((c) => c.text.split(/[:,]/)[0]));
  const daysLeft = daysBetween(today, r.input.date);

  const list = (items: typeof tasks) => (
    <ul className="rs-tasks">
      {items.map((t) => (
        <TaskRow key={t.id} t={t} today={today} done={!!done[t.id]} onToggle={(v) => toggle(t.id, v)} changed={changed.has(t.title)} />
      ))}
    </ul>
  );

  return (
    <Page
      title="Checklist"
      round={rounds}
      state="go"
      owner="workhorse"
      callWord={change?.touched.has("checklist") ? "Revised for the change" : returnsWord(rounds)}
      headingLevel={3}
      className="rs-check"
    >
      <p className="rs-check__left">
        <span className="rs-check__days display">{daysLeft}</span>
        <span>
          {daysLeft === 1 ? "day" : "days"} until {shortDay(r.input.date)}, every date counted from today, {shortDay(today)}
        </span>
      </p>
      <h4 className="rs-sub rs-sub--paper">{week.length ? "This week" : "Start with these"}</h4>
      {list(now)}
      {later.length > 0 && (
        <>
          <h4 className="rs-sub rs-sub--paper">After that</h4>
          {list(later)}
        </>
      )}
    </Page>
  );
}

function TaskRow({
  t,
  today,
  done,
  onToggle,
  changed,
}: {
  t: PlanResult["checklist"]["tasks"][number];
  today: string;
  done: boolean;
  onToggle: (v: boolean) => void;
  changed: boolean;
}) {
  return (
    <>
      <TaskItem
        title={changed ? `${t.title} *` : t.title}
        who={t.owner}
        due={shortDay(t.due)}
        left={leftWords(today, t.due)}
        rush={t.rush}
        done={done}
        onToggle={onToggle}
      />
      <li className="rs-taskwhy">
        <Why why={t.why} subject={`for ${t.title}`} />
      </li>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Risks and readiness                                                */
/* ------------------------------------------------------------------ */

const PART: Record<ItemId, string> = { budget: "Budget", schedule: "The day", checklist: "Checklist" };

export function RisksPart({ r }: { r: PlanResult }) {
  const blockers = r.openIssues.filter((i) => i.severity === "blocker");
  const warnings = r.openIssues.filter((i) => i.severity === "warning");
  const issues = [...blockers, ...warnings];
  const m = r.dayRun.final.metrics;
  const sum = r.budget.lines.reduce((s, l) => s + l.amount, 0);
  const verdict = blockers.length
    ? `${blockers.length} problem${blockers.length === 1 ? "" : "s"} can still stop the day. Each one says what to change.`
    : warnings.length
      ? `Nothing stops the day. ${warnings.length === 1 ? "One thing is" : `${warnings.length} things are`} worth watching.`
      : "Nothing is left to fix. Every check on the budget, the day and the checklist passes.";

  return (
    <section className="rs-risks" aria-labelledby="rs-risks-h">
      <div className="rs-ready">
        <h3 id="rs-risks-h" className="rs-h">
          Risks and readiness
        </h3>
        <p className="rs-ready__score">
          <span className="rs-ready__n display">{r.health}</span>
          <span className="rs-ready__of">ready out of 100</span>
        </p>
        <p className="rs-ready__text">{verdict}</p>
        <p className="rs-ready__how">Each problem that can stop the day takes 25 points off, each risk to watch takes 6.</p>
      </div>
      {issues.length ? (
        <ol className="rs-issues">
          {issues.map((i) => (
            <li key={`${i.checkId}-${i.title}`} className="rs-issue">
              <div className="rs-issue__top">
                <Call kind={i.severity === "blocker" ? "hold" : "standby"} word={i.severity === "blocker" ? "Can stop the day" : "Worth watching"} />
                <span className="rs-issue__part">{PART[i.itemId]}</span>
              </div>
              <p className="rs-issue__title">{i.title}</p>
              <p className="rs-issue__ev">{i.evidence}</p>
              <p className="rs-issue__fix">{i.fix}</p>
              <p className="rs-issue__by">
                <AgentSign agent="devil" />
                {i.source === "llm" ? "Devil's Advocate, reading the plan" : "Devil's Advocate, checked in numbers"}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <div className="rs-clear">
          <h4 className="rs-sub">What was checked</h4>
          <ul className="rs-clear__list">
            <li>
              The budget lines add up to {money(sum, r.input.currency)}, your whole budget, and {CATEGORY_LABEL.catering.toLowerCase()} come to{" "}
              {money((r.budget.lines.find((l) => l.category === "catering")?.amount ?? 0) / r.input.guests, r.input.currency)} a guest.
            </li>
            <li>
              The day ran from {r.schedule.blocks[0]?.start} to {m.actualFinish} with {r.input.guests} guests: the longest bar wait was {m.peakBarWait} minutes
              {m.mealPlanned > 0 ? `, and the meal needs ${m.mealNeeded} of its ${m.mealPlanned} minutes` : ""}.
            </li>
            <li>Every checklist deadline falls between today and the event day.</li>
          </ul>
        </div>
      )}
    </section>
  );
}
