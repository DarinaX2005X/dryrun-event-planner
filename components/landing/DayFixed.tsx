import { RunSheet, type RunRow } from "@/components/kit";
import type { DayIncident } from "@/lib/domain";
import { Reveal } from "./Reveal";
import { blockAt, type Rehearsal } from "./story";

type Norm = { label: string; value: string; source: string };

const NORMS_SHOWN = 5;

/**
 * Run the day, the second time: the same sample after Workhorse's day-run fixer,
 * with what changed and where the norms of the simulation come from.
 */
export function DayFixed({ r }: { r: Rehearsal }) {
  const { first, final } = r.result.dayRun;
  // Each problem of the first run, fixed on the block where it happened (a meal on the meal block, an overrun at the end).
  const fixes = new Map<string, string>();
  const placeOf = (i: DayIncident) =>
    i.kind === "meal"
      ? first.blocks.find((b) => b.kind === "meal")?.id
      : i.kind === "overtime"
        ? first.blocks[first.blocks.length - 1]?.id
        : blockAt(first.blocks, i.at)?.id;
  for (const i of first.incidents.filter((x) => x.severity === "blocker")) {
    const id = placeOf(i);
    if (id && !fixes.has(id)) fixes.set(id, i.fix);
  }

  const rows: RunRow[] = final.blocks
    .filter((b) => b.kind !== "setup")
    .map((b) => ({
      id: b.id,
      start: b.actualStart,
      end: b.actualEnd,
      title: b.title,
      who:
        b.plannedStart !== first.blocks.find((f) => f.id === b.id)?.plannedStart
          ? `Moved from ${first.blocks.find((f) => f.id === b.id)?.plannedStart}`
          : undefined,
      fixed: fixes.get(b.id),
    }));
  const fm = first.metrics;
  const m = final.metrics;
  // The engine lists its norms either flat or grouped by event type; read both shapes.
  const raw: unknown = final.norms;
  const allNorms = (Array.isArray(raw) ? raw : Object.values(raw as Record<string, unknown>).flat()) as Norm[];
  // The norms behind the problems this run found come first, then the rest, as the engine lists them.
  const found = first.incidents.map((i) => i.kind);
  const related = (n: Norm) => found.some((k) => n.label.toLowerCase().includes(k === "checkin" ? "check-in" : k === "bar" ? "bartend" : k));
  const norms = [...allNorms.filter(related), ...allNorms.filter((n) => !related(n))].slice(0, NORMS_SHOWN);
  const held = r.result.dayRun.verdicts[r.result.dayRun.verdicts.length - 1]?.outcome === "approved";

  return (
    <section className="lp-day" aria-labelledby="lp-day-h">
      <Reveal className="stage lp-day__stage">
        <div className="lp-run lp-run--fixed">
          <RunSheet rows={rows} label={`The day of the sample, ${r.label}, after the fix`} />
        </div>
        <p className="lp-day__end">
          <span className="lp-day__time display">{m.actualFinish}</span>
          <span>
            {held && m.overtimeMinutes === 0
              ? `The venue empties on time, as booked. Before the fix the day ran to ${fm.actualFinish}.`
              : `The venue empties at ${m.actualFinish}.`}
          </span>
        </p>
      </Reveal>

      <div className="lp-day__side">
        <h2 className="lp-h2" id="lp-day-h">
          Then the day is run again until it holds
        </h2>
        <p className="lp-text">
          The day run is plain code, not a guess. Guests arrive over time, drinks are ordered and poured, courses go out as fast as the staff allows and
          speeches run over. Where a line gets too long or a block overruns, Workhorse books more staff or moves the minutes and runs the day again.
        </p>
        <div className="lp-day__block">
          <h3 className="lp-h3">What the fixer changed</h3>
          <ul className="lp-changes" aria-label="Changes made after the first run">
            {r.fixerChanges.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        <div className="lp-day__block" id="numbers">
          <h3 className="lp-h3">Where the numbers come from</h3>
          <dl className="lp-norms">
            {norms.map((n) => (
              <div key={n.label} className="lp-norm">
                <dt>{n.label}</dt>
                <dd>
                  {n.value}
                  <span className="lp-norm__src">{n.source}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
