"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Call, Measure, RunSheet, type MeasurePart, type RunRow } from "@/components/kit";
import type { DayIncident, DayRun, Staffing } from "@/lib/domain";
import { toMinutes } from "@/lib/tools/dates";

/** Minutes from one clock time to a later one, across midnight if needed. */
function span(from: string, to: string): number {
  const d = toMinutes(to) - toMinutes(from);
  return d < 0 ? d + 1440 : d;
}

function clockAfter(origin: string, minutes: number): string {
  const t = (((toMinutes(origin) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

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
  // Where the day breaks (blocker) the row holds; where it only runs tight (warning) the row keeps its rail and says so.
  const holds = new Map<string, DayIncident[]>();
  const tight = new Map<string, DayIncident[]>();
  if (withHolds) {
    for (const inc of day.incidents) {
      const into = inc.severity === "blocker" ? holds : inc.severity === "warning" ? tight : undefined;
      const id = into && blockOf(day, inc);
      if (into && id) into.set(id, [...(into.get(id) ?? []), inc]);
    }
  }
  const prev = new Map(before?.blocks.map((b) => [b.id, b]));
  return day.blocks.map((b) => {
    const hit = holds.get(b.id);
    const warn = tight.get(b.id);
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
      warn: warn ? warn.map((i) => i.evidence).join(" ") : undefined,
      fixed: moved ? `Planned ${old.plannedStart} to ${old.plannedEnd} before, now ${b.plannedStart} to ${b.plannedEnd}.` : undefined,
    };
  });
}

/**
 * The day laid along the tape against the hour the venue must be empty. Each block of the main sequence
 * runs to the start of the next one, so pauses stay inside the length and nothing parallel is counted twice.
 */
function tapeOf(day: DayRun) {
  const main = day.blocks.filter((b) => b.kind !== "kids" && b.kind !== "weather");
  if (!main.length) return undefined;
  const origin = main[0].actualStart;
  const blocks = [...main].sort((a, b) => span(origin, a.actualStart) - span(origin, b.actualStart));
  const blockers = day.incidents.filter((i) => i.severity === "blocker" && i.kind !== "overtime");
  const parts: MeasurePart[] = blocks.map((b, i) => ({
    key: b.id,
    label: b.title,
    value: Math.max(1, i < blocks.length - 1 ? span(b.actualStart, blocks[i + 1].actualStart) : span(b.actualStart, b.actualEnd)),
    hold: blockers.some((x) => b.actualStart <= x.at && x.at < b.actualEnd) || undefined,
  }));
  const limit = span(origin, day.metrics.plannedFinish);
  const total = parts.reduce((s, p) => s + p.value, 0);
  return { origin, parts, limit, total, spare: limit - total, marks: blockers.map((i) => ({ at: span(origin, i.at), label: i.title })), blockers };
}

/** The parts of the tape up to a minute of the day: the blade is pulled as far as the run has got. */
function cut(parts: MeasurePart[], upTo: number): MeasurePart[] {
  const out: MeasurePart[] = [];
  let start = 0;
  for (const p of parts) {
    if (start >= upTo) break;
    out.push({ ...p, value: Math.min(p.value, upTo - start), hold: undefined });
    start += p.value;
  }
  return out.length ? out : [{ ...parts[0], value: 1, hold: undefined }];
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

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * Run the day: the tape is pulled along the day as the run walks it block by block and stops on the block
 * where the day breaks (Hold). When a fix comes back, the tape shows the fixed day with the first run's end
 * left as a pencil line, and the second run sheet under it shows what moved. A day that holds runs to the end
 * and says what was checked.
 */
export function DayRunView({
  runs,
  fixer,
  finished,
  big,
  part,
}: {
  runs: DayRun[];
  fixer: string[];
  finished: boolean;
  big?: boolean;
  /** Under a finished plan the run is one part of "How the agents checked it": its heading steps down to a part's. */
  part?: boolean;
}) {
  const first = runs[0];
  const last = runs.length > 1 ? runs[runs.length - 1] : undefined;
  const firstRows = rowsFor(first, true);
  const holdIndex = firstRows.findIndex((r) => r.hold);
  const target = holdIndex >= 0 ? holdIndex : firstRows.length - 1;
  const reduce = useReducedMotion();
  const narrow = useNarrow();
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
  const Group = part ? "h4" : "h3";

  // The tape: the first run as far as it has got; once a fix is back, the fixed day with the first end in pencil.
  const firstTape = tapeOf(first);
  const shown = last && arrived ? tapeOf(last) : firstTape;
  const hero = big && !narrow;
  let tape: ReactNode = null;
  if (firstTape && shown) {
    const walking = !arrived && shown === firstTape;
    const reached = walking ? span(firstTape.origin, firstRows[at]?.end ?? firstRows[at]?.start ?? firstTape.origin) : shown.total;
    const fixedTape = shown !== firstTape;
    const verdict = walking
      ? `Running ${firstRows[at]?.start ?? ""}`
      : shown.spare < 0
        ? `Ends at ${clockAfter(shown.origin, shown.total)}, ${-shown.spare} min past closing`
        : shown.blockers.length
          ? `Ends in time, but breaks at ${shown.blockers[0].at}`
          : shown.spare === 0
            ? `Ends at ${clockAfter(shown.origin, shown.total)}, the hour the venue must be empty`
            : `Ends at ${clockAfter(shown.origin, shown.total)}, ${shown.spare} min before the venue must be empty`;
    tape = (
      <div
        className={`ws-daytape${hero ? " ws-daytape--hero" : ""}${shown.spare === 0 || walking ? " ws-daytape--flush" : ""}${walking ? " ws-daytape--walking" : ""}`}
      >
        <Measure
          size={hero ? "hero" : "row"}
          housing={hero}
          caption={fixedTape ? `Run ${last?.round} of the day, after the fix` : "The day by the clock, as the first run lives it"}
          parts={walking ? cut(shown.parts, Math.max(reached, 1)) : shown.parts}
          limit={shown.limit}
          limitLabel={`Venue until ${clockAfter(shown.origin, shown.limit)}`}
          format={(n) => `${Math.round(Math.abs(n))} min`}
          scaleFormat={(n) => clockAfter(shown.origin, n)}
          origin={toMinutes(shown.origin)}
          step={15}
          majorEvery={4}
          was={fixedTape && firstTape.total !== shown.total ? firstTape.total : undefined}
          wasLabel={fixedTape && firstTape.total !== shown.total ? `First run ended ${clockAfter(firstTape.origin, firstTape.total)}` : undefined}
          marks={walking ? [] : shown.marks}
          verdict={verdict}
        />
      </div>
    );
  }

  return (
    <section className={`ws-day${big ? " ws-day--big" : ""}`} aria-labelledby="day-title">
      <div className="ws-day__head">
        {part ? (
          <h3 className="ws-day__title ws-day__title--part" id="day-title">
            Run the day
          </h3>
        ) : (
          <h2 className="ws-day__title display" id="day-title">
            Run the day
          </h2>
        )}
        {!arrived ? (
          <Call kind="drafting" word={`Running ${firstRows[at]?.start ?? ""}`} />
        ) : breaks ? (
          <Call kind="hold" word={`Hold at ${holdAt}`} />
        ) : (
          <Call kind="go" word="The day ran with no stops" />
        )}
      </div>

      {tape}

      <div className="ws-day__grid">
        <div className="ws-day__runs">
          <RunSheet
            rows={arrived ? firstRows : firstRows.map((r) => ({ ...r, hold: undefined, warn: undefined }))}
            at={firstRows[at]?.id}
            label="First run of the day"
          />
          {last && arrived && (
            <>
              <Call kind={stillBreaks ? "hold" : "go"} word={stillBreaks ? `Run ${last.round} still breaks` : `Run ${last.round}, no stops`} />
              <RunSheet rows={rowsFor(last, true, first)} label={`Run ${last.round} of the day`} />
            </>
          )}
        </div>

        <div className="ws-day__side" aria-live="polite">
          {arrived && breaks && (
            <div className="ws-day__group">
              <Group className="ws-h3">Where the day breaks</Group>
              <ol>
                {blockers.map((i) => (
                  <li className="ws-incident" key={i.id}>
                    <Call kind="hold" word={i.title} />
                    <p className="ws-incident__evidence">{i.evidence}</p>
                    <p className="ws-incident__fix">{i.fix}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {arrived && last && (
            <div className="ws-day__group">
              <Group className="ws-h3">How it was fixed</Group>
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
            <div className="ws-day__group">
              <Group className="ws-h3">What the run checked</Group>
              <div className="ws-facts-list" role="table" aria-label="What the run checked">
                <Fact label="Most guests on site at once" value={`${m.peakOnSite}`} />
                <Fact label="Longest wait at the bar" value={m.peakBarWait ? `${m.peakBarWait} min at ${m.peakBarWaitAt}` : "No line"} />
                <Fact label="Longest wait to get in" value={m.peakCheckinWait ? `${m.peakCheckinWait} min at ${m.peakCheckinWaitAt}` : "No line"} />
                {m.mealPlanned > 0 && <Fact label="Meal needs, and has" value={`${m.mealNeeded} of ${m.mealPlanned} min`} />}
                <Fact label="Venue empty by" value={`${m.actualFinish}, booked to ${m.plannedFinish}`} />
              </div>
            </div>
          )}

          {arrived && warnings.length > 0 && (
            <div className="ws-day__group">
              <Group className="ws-h3">Risks to watch on the day</Group>
              <ol>
                {warnings.map((i) => (
                  <li className="ws-incident" key={i.id}>
                    <Call kind="standby" word={i.title} />
                    <p className="ws-incident__evidence">{i.evidence}</p>
                    <p className="ws-incident__fix">{i.fix}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {arrived && !breaks && first.norms.length > 0 && (
            <div className="ws-day__group">
              <Group className="ws-h3">Why it holds</Group>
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
