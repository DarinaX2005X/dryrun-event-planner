"use client";

import { useEffect, useState } from "react";
import { AgentSign, Measure, NoteSlip, Page, PlanLine, Reason, RunSheet, TaskItem, money, type PageState, type RunRow } from "@/components/kit";
import type { ItemId, PlanResult } from "@/lib/domain";
import { CATEGORY_LABEL } from "@/lib/profiles";
import { daysBetween } from "@/lib/tools/dates";
import { blockAt, clockAfter, fixedIncidents, leftWords, returnsWord, roundsFor, sharePct, shortDay, span, type ChangeSet, type DayTape } from "./model";

/** The state of a part on the finished sheet: waiting on the person, still failing a check, or approved. */
export function partState(r: PlanResult, item: ItemId): PageState {
  if (r.escalations.some((e) => e.itemId === item)) return "yours";
  if (r.openIssues.some((i) => i.itemId === item && i.severity === "blocker")) return "hold";
  if (item === "schedule" && r.dayRun.verdicts.at(-1)?.outcome === "sent_back") return "hold";
  return "go";
}

function callWord(state: PageState, rounds: number, revised: boolean) {
  if (state === "yours") return "Your decision";
  if (state === "hold") return "Still fails a check";
  return revised ? "Revised for the change" : returnsWord(rounds);
}

/* ------------------------------------------------------------------ */
/* The day along the venue's hours: the sheet's main object            */
/* ------------------------------------------------------------------ */

export function DayTapePart({ tape }: { tape: DayTape }) {
  return (
    <div className={`rs-tape${tape.spare === 0 && !tape.marks.length ? " rs-tape--flush" : ""}`}>
      <div className="rs-tape__inner">
        <Measure
          size="hero"
          housing
          caption="The day by the clock, as the last run lived it"
          parts={tape.parts}
          limit={tape.limit}
          limitLabel={`Venue until ${tape.closes}`}
          format={(n) => `${Math.round(Math.abs(n))} min`}
          scaleFormat={(n) => clockAfter(tape.origin, n)}
          step={15}
          majorEvery={4}
          was={tape.was}
          wasLabel={tape.wasLabel}
          marks={tape.marks}
          verdict={tape.verdict}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Budget: lines laid against the budget, each with its share          */
/* ------------------------------------------------------------------ */

export function BudgetPart({ r, change }: { r: PlanResult; change?: ChangeSet }) {
  const cur = r.input.currency;
  const total = r.input.budget;
  const lines = [...r.budget.lines].sort((a, b) => b.amount - a.amount);
  const sum = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const rounds = roundsFor(r, "budget", change);
  const state = partState(r, "budget");
  const whole = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(Math.abs(n));
  const diff = Math.round((total - sum) * 100) / 100;
  return (
    <Page
      title="Budget"
      round={rounds}
      state={state}
      owner="workhorse"
      callWord={callWord(state, rounds, !!change?.touched.has("budget"))}
      fill={total ? sum / total : undefined}
      className="rs-budget"
    >
      <p className="rs-figure">
        <span className="rs-figure__n display">{money(sum, cur)}</span>
        <span className={`rs-figure__of${diff === 0 ? "" : " rs-figure__of--off"}`}>
          {diff === 0 ? `all of your ${money(total, cur)}` : diff > 0 ? `${money(diff, cur)} not assigned` : `${money(-diff, cur)} over your budget`}
        </span>
      </p>
      <Measure
        bare
        caption="Each line laid against the budget, largest first"
        verdict={diff === 0 ? "Exactly to the budget" : undefined}
        parts={lines.map((l) => ({ key: l.category, label: l.label, value: l.amount }))}
        limit={total}
        limitLabel={`Budget ${whole(total)}`}
        format={whole}
      />
      <div role="table" aria-label="Budget by line, largest first, with each line's share of the budget" className="rs-lines">
        {lines.map((l) => {
          const was = change?.budgetWas.get(l.category);
          return (
            <PlanLine
              key={l.category}
              label={l.label}
              detail={l.note || undefined}
              figure={
                <>
                  {money(l.amount, cur)}
                  <span className="rs-share">{sharePct(l.amount, total)}</span>
                </>
              }
              was={was !== undefined ? money(was, cur) : undefined}
              why={l.why}
            />
          );
        })}
        <PlanLine label="Total" figure={money(sum, cur)} total />
      </div>
      {change?.changes
        .filter((c) => c.item === "budget" && c.kind !== "changed")
        .map((c) => (
          <p key={c.text} className="rs-note">
            {c.text}
          </p>
        ))}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* The day: the run of show as the last run lived it                   */
/* ------------------------------------------------------------------ */

export function DayPart({ r, change }: { r: PlanResult; change?: ChangeSet }) {
  const { first, final } = r.dayRun;
  const holds = final.incidents.filter((i) => i.severity === "blocker");
  const holdAt = new Map<string, (typeof holds)[number]>();
  for (const i of holds) {
    const id = blockAt(final, i.at);
    if (id && !holdAt.has(id)) holdAt.set(id, i);
  }
  const fixedAt = new Map<string, string[]>();
  for (const i of fixedIncidents(first, final)) {
    const id = blockAt(first, i.at) ?? final.blocks.at(-1)?.id;
    if (id) fixedAt.set(id, [...(fixedAt.get(id) ?? []), i.fix]);
  }
  const old = new Map((change?.before.schedule.blocks ?? []).map((b) => [b.title, b]));
  const staffing = r.schedule.staffing ?? final.staffing;
  const m = final.metrics;
  const rounds = roundsFor(r, "schedule", change);
  const state = partState(r, "schedule");
  const start = r.schedule.blocks[0]?.start;
  const fill = start ? span(start, m.actualFinish) / Math.max(1, span(start, m.plannedFinish)) : undefined;

  const rows: RunRow[] = r.schedule.blocks.map((b) => {
    const hold = holdAt.get(b.id);
    const o = change ? old.get(b.title) : undefined;
    const moved = o && (o.start !== b.start || o.end !== b.end) ? `Was ${o.start} to ${o.end}.` : change && !o ? "New in this version." : "";
    const fixes = fixedAt.get(b.id);
    return {
      id: b.id,
      start: b.start,
      end: b.end,
      title: b.title,
      who: [b.owner, b.note, moved].filter(Boolean).join(". ").replace(/\.\./g, "."),
      hold: hold ? `${hold.title}. ${hold.evidence}` : undefined,
      fixed: fixes ? `Fixed after the first run: ${fixes.join(" ")}` : undefined,
      why: b.why,
    };
  });

  const staff: [string, number][] = [
    ["Bartenders", staffing.bartenders],
    ["Servers", staffing.servers],
    ...(staffing.checkin > 0 ? [["Check-in desks", staffing.checkin] as [string, number]] : []),
    ...(staffing.service !== "plated" ? [["Serving lines", staffing.buffetLines] as [string, number]] : []),
  ];
  const measured: [string, string][] = [
    ["Longest bar wait", `${m.peakBarWait} min`],
    ...(m.peakCheckinWait > 0 ? [["Longest wait at the door", `${m.peakCheckinWait} min`] as [string, string]] : []),
    ...(m.mealPlanned > 0 ? [["Meal needs", `${m.mealNeeded} of ${m.mealPlanned} min`] as [string, string]] : []),
    ["Venue empty at", m.overtimeMinutes > 0 ? `${m.actualFinish}, ${m.overtimeMinutes} min late` : m.actualFinish],
  ];

  return (
    <Page
      title="The day"
      round={rounds}
      state={state}
      owner="workhorse"
      callWord={callWord(state, rounds, !!change?.touched.has("schedule"))}
      fill={fill}
      className="rs-day"
    >
      <RunSheet rows={rows} label="The day, block by block" />
      <div className="rs-day__facts">
        <div>
          <h4 className="rs-sub">Staff on the day</h4>
          <dl className="rs-rows">
            {staff.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="display">{v}</dd>
              </div>
            ))}
          </dl>
          <Reason
            about="the day's staff"
            why={{
              agent: staffing.why.agent,
              reason: (
                <>
                  {staffing.why.reason}
                  {final.norms.map((n) => (
                    <span key={n.label} className="rs-norm">
                      {n.label}: {n.value}. <span className="rs-norm__src">{n.source}</span>
                    </span>
                  ))}
                </>
              ),
            }}
          />
        </div>
        <div>
          <h4 className="rs-sub">In the last run of the day</h4>
          <dl className="rs-rows">
            {measured.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="display">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Checklist: dated from today, this week first                        */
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
  const state = partState(r, "checklist");
  const [done, toggle] = useDone(`dryrun-done-${r.input.date}-${r.input.eventType}`);
  const old = new Map((change?.before.checklist.tasks ?? []).map((t) => [t.title, t]));
  const daysLeft = daysBetween(today, r.input.date);
  const lastDue = tasks.at(-1)?.due;
  const fill = lastDue && daysLeft > 0 ? Math.max(0, daysBetween(today, lastDue)) / daysLeft : undefined;

  const list = (items: typeof tasks, label: string) => (
    <ul className="rs-tasks" aria-label={label}>
      {items.map((t) => {
        const o = change ? old.get(t.title) : undefined;
        const note = change ? (!o ? ", new in this version" : o.due !== t.due ? `, was ${shortDay(o.due)}` : "") : "";
        return (
          <TaskItem
            key={t.id}
            title={t.title}
            who={t.owner}
            due={shortDay(t.due)}
            left={`${leftWords(today, t.due)}${note}`}
            rush={t.rush}
            done={!!done[t.id]}
            onToggle={(v) => toggle(t.id, v)}
            why={t.why}
          />
        );
      })}
    </ul>
  );

  return (
    <Page
      title="Checklist"
      round={rounds}
      state={state}
      owner="workhorse"
      callWord={callWord(state, rounds, !!change?.touched.has("checklist"))}
      fill={fill}
      className="rs-check"
    >
      <p className="rs-figure">
        <span className="rs-figure__n display">
          {daysLeft} {daysLeft === 1 ? "day" : "days"}
        </span>
        <span className="rs-figure__of">
          until {shortDay(r.input.date)}, every date counted from today, {shortDay(today)}
        </span>
      </p>
      <div className="rs-check__lists">
        <h4 className="rs-sub">{week.length ? "This week" : "Start with these"}</h4>
        {list(now, week.length ? "This week" : "Start with these")}
        {later.length > 0 && (
          <>
            <h4 className="rs-sub">After that</h4>
            {list(later, "After that")}
          </>
        )}
      </div>
      {change?.changes
        .filter((c) => c.item === "checklist" && c.kind === "removed")
        .map((c) => (
          <p key={c.text} className="rs-note">
            {c.text}
          </p>
        ))}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* What can still stop the day: a held board above the rest            */
/* ------------------------------------------------------------------ */

const PART: Record<ItemId, string> = { budget: "Budget", schedule: "The day", checklist: "Checklist" };

export function HoldPart({ r }: { r: PlanResult }) {
  const blockers = r.openIssues.filter((i) => i.severity === "blocker");
  if (!blockers.length) return null;
  return (
    <Page
      title={blockers.length === 1 ? "One problem can still stop the day" : `${blockers.length} problems can still stop the day`}
      state="hold"
      owner="devil"
      callWord="Fix before the day"
      className="rs-hold"
    >
      <ol className="rs-slips">
        {blockers.map((i) => (
          <NoteSlip key={`${i.checkId}-${i.title}`} title={`${PART[i.itemId]}: ${i.title}`} evidence={i.evidence} fix={i.fix} />
        ))}
      </ol>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* What was checked: what holds, and what is worth watching            */
/* ------------------------------------------------------------------ */

export function ChecksPart({ r }: { r: PlanResult }) {
  const final = r.dayRun.final;
  const warnings = r.openIssues.filter((i) => i.severity === "warning");
  const blockers = r.openIssues.filter((i) => i.severity === "blocker");
  const sum = r.budget.lines.reduce((s, l) => s + l.amount, 0);
  const cur = r.input.currency;
  const food = r.budget.lines.find((l) => l.category === "catering")?.amount ?? 0;
  const tasks = r.checklist.tasks;
  const inTime = tasks.every((t) => t.due >= r.brief.context.today && t.due <= r.input.date);
  const passed = final.checks.filter((c) => c.status === "ok");

  const verdict = blockers.length
    ? `${blockers.length === 1 ? "One problem" : `${blockers.length} problems`} can still stop the day. Each says what to change, above.`
    : warnings.length
      ? `Nothing stops the day. ${warnings.length === 1 ? "One thing is" : `${warnings.length} things are`} worth watching.`
      : "Nothing is left to fix. Every check on the budget, the day and the checklist passes.";

  return (
    <section className="rs-checks" aria-labelledby="rs-checks-h">
      <div className="rs-checks__lead">
        <h3 id="rs-checks-h" className="rs-h">
          What Devil&apos;s Advocate checked
        </h3>
        <p className="rs-ready">
          <span className="rs-ready__n display">{r.health}</span>
          <span className="rs-ready__of">ready out of 100</span>
        </p>
        <p className="rs-ready__text">{verdict}</p>
        <p className="rs-ready__how">Each problem that can stop the day takes 25 points off, each thing worth watching takes 6.</p>
      </div>
      <div className="rs-checks__lists">
        {warnings.length > 0 && (
          <div className="rs-group">
            <h4 className="rs-sub">Worth watching</h4>
            <ul>
              {warnings.map((i) => (
                <li key={`${i.checkId}-${i.title}`} className="rs-check-row rs-check-row--watch">
                  <span className="rs-check-row__part">{PART[i.itemId]}</span>
                  <p className="rs-check-row__t">{i.title}</p>
                  <p className="rs-check-row__d">{i.evidence}</p>
                  <p className="rs-check-row__fix">{i.fix}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="rs-group">
          <h4 className="rs-sub">Holds</h4>
          <ul>
            <li className="rs-check-row">
              <span className="rs-check-row__part">Budget</span>
              <p className="rs-check-row__t">The lines add up to {money(sum, cur)}</p>
              <p className="rs-check-row__d">
                Your budget is {money(r.input.budget, cur)}. {food > 0 && `${CATEGORY_LABEL.catering} come to ${money(food / r.input.guests, cur)} a guest.`}
              </p>
            </li>
            {passed.map((c) => (
              <li key={c.id} className="rs-check-row">
                <span className="rs-check-row__part">The day</span>
                <p className="rs-check-row__t">{c.label}</p>
                <p className="rs-check-row__d">{c.detail}</p>
                <Reason about={c.label} label="Against what?" why={{ agent: "devil", reason: `${c.norm}. ${c.source}` }} />
              </li>
            ))}
            {inTime && (
              <li className="rs-check-row">
                <span className="rs-check-row__part">Checklist</span>
                <p className="rs-check-row__t">Every deadline falls between today and the event</p>
                <p className="rs-check-row__d">
                  {tasks.length} tasks from {shortDay(tasks[0]?.due ?? r.input.date)} to {shortDay(tasks.at(-1)?.due ?? r.input.date)}.
                </p>
              </li>
            )}
          </ul>
        </div>
        <p className="rs-by">
          <AgentSign agent="devil" />
          Sums, times and dates are checked by code; the day is run in five-minute steps.
        </p>
      </div>
    </section>
  );
}
