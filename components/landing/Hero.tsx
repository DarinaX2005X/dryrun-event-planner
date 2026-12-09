import { Brand, Measure, type MeasurePart } from "@/components/kit";
import type { DayIncident, DayRun } from "@/lib/domain";
import { FollowSpot } from "./FollowSpot";
import { blockAt, clock, sampleHref, span, toMin, wholeMoney, type Landing } from "./story";

export const PLAN_HREF = "/plan";

export function TopBar() {
  return (
    <header className="lp-top">
      <Brand />
      <nav className="lp-top__links" aria-label="Main">
        <a className="lp-link" href="#how">
          How it works
        </a>
        <a className="btn btn--secondary" href={PLAN_HREF}>
          Plan my event
        </a>
      </nav>
    </header>
  );
}

/** The two ways in, the same everywhere on the page. */
export function Actions({ sampleId, className = "lp-actions" }: { sampleId: string; className?: string }) {
  return (
    <div className={className}>
      <a className="btn btn--primary" href={PLAN_HREF}>
        Plan my event
      </a>
      <a className="btn btn--secondary" href={sampleHref(sampleId)}>
        Try a sample
      </a>
    </div>
  );
}

/**
 * A day of the run laid along the tape: each block is a length from its start to the next block's start,
 * so the gaps between blocks stay inside the day and the tape ends exactly where the venue empties.
 * The limit is the hour the venue closes; what runs past it is the overrun.
 */
export function dayTape(run: DayRun, incidents: DayIncident[]) {
  const blocks = run.blocks.filter((b) => b.kind !== "setup");
  const origin = blocks[0]?.actualStart ?? "00:00";
  const at = (hhmm: string) => span(origin, hhmm);
  const held = new Set(incidents.map((i) => blockAt(blocks, i.at)?.id).filter(Boolean));
  const parts: MeasurePart[] = blocks.map((b, i) => ({
    key: b.id,
    label: b.title,
    value: at(blocks[i + 1]?.actualStart ?? b.actualEnd) - at(b.actualStart),
    hold: held.has(b.id),
  }));
  return {
    parts,
    origin,
    limit: at(run.metrics.plannedFinish),
    marks: incidents.filter((i) => at(i.at) <= at(run.metrics.actualFinish)).map((i) => ({ at: at(i.at), label: i.title })),
  };
}

/**
 * The first screen: the promise under the lamp, and one object across the whole frame:
 * the sample's day pulled out of the tape's case against the hour the venue closes.
 * The blade is pulled on load; a red cut marks where the day does not hold. All of it is read from a real run.
 */
export function Hero({ data }: { data: Landing }) {
  const { day, incidents } = data;
  const run = day.result.dayRun.first;
  const m = run.metrics;
  // Only a break is cut red into the blade; a place where the day holds but runs tight is said in words.
  const breaks = incidents.filter((i) => i.severity === "blocker");
  const tight = incidents.find((i) => i.severity !== "blocker");
  const tape = dayTape(run, breaks.slice(0, 1));
  const late = m.overtimeMinutes > 0;
  const problems = breaks.length;

  return (
    <section className="lp-hero" aria-labelledby="lp-h1">
      <FollowSpot />
      <div className="lp-hero__copy">
        <h1 className="lp-h1" id="lp-h1">
          Rehearse your event before it happens
        </h1>
        <p className="lp-lead">
          Enter the date, the budget and the guests. Three agents write the budget, the day and a checklist. Dry Run then plays the day minute by minute and
          shows where it does not fit.
        </p>
        <Actions sampleId={day.sampleId} />
      </div>
      <div className="lp-hero__tape">
        <Measure
          size="hero"
          housing
          caption={`Sample: ${day.label}. The day as Dry Run played it`}
          parts={tape.parts}
          limit={tape.limit}
          limitLabel={`Venue until ${m.plannedFinish}`}
          format={(n) => `${Math.round(Math.abs(n))} min`}
          scaleFormat={(n) => clock(toMin(tape.origin) + n)}
          origin={toMin(tape.origin)}
          step={15}
          majorEvery={4}
          marks={tape.marks}
          verdict={
            late
              ? `Ends at ${m.actualFinish}, ${m.overtimeMinutes} min past closing${m.overtimeCost > 0 ? `: ${wholeMoney(m.overtimeCost, day.input.currency)} in overtime` : ""}`
              : problems > 0
                ? `Ends at ${m.actualFinish} as booked, ${problems === 1 ? "with one place that does not hold" : `with ${problems} places that do not hold`}`
                : tight
                  ? `Ends at ${m.actualFinish} as booked. Tight spot: ${tight.title.replace(/^./, (c) => c.toLowerCase())}`
                  : `Ends at ${m.actualFinish} as booked`
          }
        />
      </div>
    </section>
  );
}
