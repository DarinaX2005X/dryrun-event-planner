"use client";

import { useEffect, useState } from "react";
import { Call, RunSheet, type RunRow } from "@/components/kit";
import type { DayIncident, DayRun, Staffing } from "@/lib/domain";
import { toMinutes } from "@/lib/tools/dates";

/** Minutes from the start of the day, carrying past midnight ("00:09" after "23:50"). */
function clock(day: DayRun) {
  const start = day.blocks.length ? toMinutes(day.blocks[0].plannedStart) : 0;
  return (hhmm: string) => {
    const m = toMinutes(hhmm);
    return m < start - 60 ? m + 1440 : m;
  };
}

/** Which block of the day an incident happens in. */
function blockOf(day: DayRun, inc: DayIncident): string | undefined {
  const t = clock(day);
  const at = t(inc.at);
  let hit: string | undefined;
  for (const b of day.blocks) {
    if (t(b.actualStart) <= at) hit = b.id;
    if (t(b.actualStart) <= at && at < t(b.actualEnd)) return b.id;
  }
  return hit ?? day.blocks[day.blocks.length - 1]?.id;
}

function rowsFor(day: DayRun, withHolds: boolean, before?: DayRun): RunRow[] {
  const holds = new Map<string, DayIncident[]>();
  if (withHolds) {
    for (const inc of day.incidents.filter((i) => i.severity === "blocker")) {
      const id = blockOf(day, inc);
      if (id) holds.set(id, [...(holds.get(id) ?? []), inc]);
    }
  }
  const prev = new Map(before?.blocks.map((b) => [b.id, b]));
  return day.blocks.map((b) => {
    const hit = holds.get(b.id);
    const old = prev.get(b.id);
    const moved = old && (old.plannedStart !== b.plannedStart || old.plannedEnd !== b.plannedEnd);
    return {
      id: b.id,
      start: b.actualStart,
      end: b.actualEnd,
      title: b.title,
      who:
        b.slip > 0
          ? `Ends ${b.slip} min late: ${b.rootCause ?? b.cause ?? "the block before ran over"}`
          : b.actualStart !== b.plannedStart
            ? undefined
            : "On time",
      hold: hit ? hit.map((i) => i.evidence).join(" ") : undefined,
      fixed: moved ? `Planned ${old.plannedStart} to ${old.plannedEnd} before, now ${b.plannedStart} to ${b.plannedEnd}.` : undefined,
    };
  });
}

const STAFF: { key: keyof Pick<Staffing, "bartenders" | "checkin" | "servers" | "buffetLines">; label: string }[] = [
  { key: "bartenders", label: "Bartenders" },
  { key: "checkin", label: "Check-in desks" },
  { key: "servers", label: "Servers" },
  { key: "buffetLines", label: "Buffet lines" },
];

function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduce(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

/**
 * Run the day: the first run walks hour by hour and stops on the row where the day breaks (Hold),
 * the fixed run under it shows what changed. A day that holds runs to the end and says what was checked.
 */
export function DayRunView({ runs, fixer, finished }: { runs: DayRun[]; fixer: string[]; finished: boolean }) {
  const first = runs[0];
  const last = runs.length > 1 ? runs[runs.length - 1] : undefined;
  const firstRows = rowsFor(first, true);
  const holdIndex = firstRows.findIndex((r) => r.hold);
  const target = holdIndex >= 0 ? holdIndex : firstRows.length - 1;
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const timer = window.setInterval(() => setStep((s) => (s >= target ? s : s + 1)), 420);
    return () => window.clearInterval(timer);
  }, [target, reduce]);
  const at = reduce ? target : Math.min(step, target);
  const arrived = at >= target;
  const breaks = holdIndex >= 0;
  const blockers = first.incidents.filter((i) => i.severity === "blocker");
  const warnings = (last ?? first).incidents.filter((i) => i.severity === "warning");
  const stillBreaks = last ? last.incidents.some((i) => i.severity === "blocker") : breaks && finished;
  const holdAt = blockers[0]?.at;
  const m = (last ?? first).metrics;

  return (
    <section className="ws-day" aria-labelledby="day-title">
      <div className="ws-day__head">
        <h2 className="ws-day__title display" id="day-title">
          Run the day
        </h2>
        {!arrived ? (
          <Call kind="drafting" word={`Running ${firstRows[at]?.start ?? ""}`} />
        ) : breaks ? (
          <Call kind="hold" word={`Hold at ${holdAt}`} />
        ) : (
          <Call kind="go" word="The day ran with no stops" />
        )}
      </div>

      <div className="ws-day__grid">
        <div className="ws-day__runs">
          <RunSheet rows={arrived ? firstRows : firstRows.map((r) => ({ ...r, hold: undefined }))} at={firstRows[at]?.id} label="First run of the day" />
          {last && arrived && (
            <>
              <Call kind={stillBreaks ? "hold" : "go"} word={stillBreaks ? `Run ${last.round} still breaks` : `Run ${last.round}, no stops`} />
              <RunSheet rows={rowsFor(last, true, first)} label={`Run ${last.round} of the day`} />
            </>
          )}
        </div>

        <div className="ws-day__side" aria-live="polite">
          {arrived && breaks && (
            <div>
              <h3 className="ws-h2">Where the day breaks</h3>
              <ol>
                {blockers.map((i) => (
                  <li className="ws-incident" key={i.id}>
                    <Call kind="hold" word={i.title} />
                    <p className="note__evidence">{i.evidence}</p>
                    <p className="ws-incident__fix">{i.fix}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {arrived && last && (
            <div>
              <h3 className="ws-h2">How it was fixed</h3>
              {fixer.map((t) => (
                <p className="ws-norm" key={t}>
                  {t}
                </p>
              ))}
              <div className="ws-facts-list" role="table" aria-label="Day-of staff before and after the fix">
                {STAFF.filter((s) => first.staffing[s.key] !== last.staffing[s.key]).map((s) => (
                  <div className="ws-fact" role="row" key={s.key}>
                    <span className="ws-fact__label" role="rowheader">
                      {s.label}
                    </span>
                    <span className="ws-fact__value ws-fact__value--go" role="cell">
                      {first.staffing[s.key]} to {last.staffing[s.key]}
                    </span>
                  </div>
                ))}
                <div className="ws-fact" role="row">
                  <span className="ws-fact__label" role="rowheader">
                    Venue empty by
                  </span>
                  <span className={`ws-fact__value${last.metrics.overtimeMinutes ? " ws-fact__value--hold" : " ws-fact__value--go"}`} role="cell">
                    {last.metrics.actualFinish}
                  </span>
                </div>
              </div>
            </div>
          )}

          {arrived && !breaks && (
            <div>
              <h3 className="ws-h2">What the run checked</h3>
              <div className="ws-facts-list" role="table" aria-label="What the run checked">
                <Fact label="Most guests on site at once" value={`${m.peakOnSite}`} />
                <Fact label="Longest wait at the bar" value={m.peakBarWait ? `${m.peakBarWait} min at ${m.peakBarWaitAt}` : "No line"} />
                <Fact label="Longest wait to get in" value={m.peakCheckinWait ? `${m.peakCheckinWait} min at ${m.peakCheckinWaitAt}` : "No line"} />
                {m.mealPlanned > 0 && <Fact label="Meal needs, and has" value={`${m.mealNeeded} of ${m.mealPlanned} min`} />}
                <Fact label="Venue empty by" value={`${m.actualFinish}, booked to ${m.plannedFinish}`} />
              </div>
            </div>
          )}

          {arrived && !breaks && first.norms.length > 0 && (
            <div>
              <h3 className="ws-h2">Why it holds</h3>
              <ul>
                {first.norms.slice(0, 5).map((n) => (
                  <li className="ws-incident" key={n.label}>
                    <p className="ws-norm">
                      <strong>{n.label}:</strong> {n.value}
                    </p>
                    <p className="ws-incident__fix">{n.source}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {arrived && warnings.length > 0 && (
            <div>
              <h3 className="ws-h2">Risks to watch on the day</h3>
              <ol>
                {warnings.map((i) => (
                  <li className="ws-incident" key={i.id}>
                    <Call kind="standby" word={i.title} />
                    <p className="note__evidence">{i.evidence}</p>
                    <p className="ws-incident__fix">{i.fix}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="ws-fact" role="row">
      <span className="ws-fact__label" role="rowheader">
        {label}
      </span>
      <span className="ws-fact__value" role="cell">
        {value}
      </span>
    </div>
  );
}
