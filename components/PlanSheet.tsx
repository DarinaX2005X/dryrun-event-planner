"use client";

import { useMemo, useState } from "react";
import type { PlanResult } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import type { Curveball } from "@/lib/agents/mastermind";
import { diffPlans } from "@/lib/diff";
import { money } from "@/lib/context";
import { PROFILES } from "@/lib/profiles";
import { daysBetween, formatDay } from "@/lib/tools/dates";
import { DraftPreview } from "./DraftPreview";
import { ScheduleView } from "./plan/ScheduleView";
import { BudgetView } from "./plan/BudgetView";
import { ChecklistView } from "./plan/ChecklistView";
import { BriefReading, ChangeList, Curveballs, Decisions, ExportBar, RiskList } from "./plan/Panels";

interface Props {
  run: RunState;
  previous?: PlanResult;
  onCurveball: (c: Curveball) => void;
  onShare: () => void;
  shareNote: string;
  busy: boolean;
}

/** While the loop runs: Devil's Advocate's latest objections and the drafts under review. */
function ReviewInProgress({ run }: { run: RunState }) {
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
      {run.brief ? <BriefReading brief={run.brief} /> : null}
    </section>
  );
}

/** The finished plan on paper: header, decisions, the three artefacts, risks, curveballs and export. */
export function PlanSheet({ run, previous, onCurveball, onShare, shareNote, busy }: Props) {
  const r = run.result;
  const [marks, setMarks] = useState(true);
  const changes = useMemo(() => (r && previous ? diffPlans(previous, r, r.input.currency) : []), [r, previous]);

  if (!r) return <ReviewInProgress run={run} />;

  const cur = r.input.currency;
  const name = r.input.title || PROFILES[r.input.eventType].label;
  const daysLeft = daysBetween(r.brief.context.today, r.input.date);
  const fixes = r.verdicts.filter((v) => v.outcome === "sent_back").reduce((s, v) => s + v.issues.filter((i) => i.severity === "blocker").length, 0);
  const before = marks ? r.firstDrafts : {};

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
      <Decisions escalations={run.escalations} busy={busy} onDecide={onCurveball} />
      <ChangeList changes={changes} />
      <BriefReading brief={r.brief} />

      <div className="sheet-tools">
        <label className="check check-marks">
          <input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />
          <span>{previous ? "Show what changed" : "Show Devil's Advocate's corrections"}</span>
        </label>
      </div>

      <ScheduleView schedule={r.schedule} before={before.schedule} />
      <BudgetView budget={r.budget} currency={cur} guests={r.input.guests} before={before.budget} />
      <ChecklistView
        checklist={r.checklist}
        today={r.brief.context.today}
        before={before.checklist}
        storageKey={`dryrun:${r.input.eventType}:${r.input.date}:${r.input.title}`}
      />
      <RiskList issues={r.openIssues} />
      <Curveballs busy={busy} onThrow={onCurveball} />
      <ExportBar plan={r} name={name} onShare={onShare} shareNote={shareNote} />
    </section>
  );
}
