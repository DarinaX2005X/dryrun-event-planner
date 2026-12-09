import { Brand, Measure, type MeasurePart } from "@/components/kit";
import { FollowSpot } from "./FollowSpot";
import { blockAt, roundMoney, sampleHref, type Rehearsal } from "./story";

export const PLAN_HREF = "/plan";

export function TopBar() {
  return (
    <header className="lp-top">
      <Brand />
      <nav className="lp-top__links" aria-label="Main">
        <a className="lp-link" href="#how">
          How it works
        </a>
        <a className="btn btn--secondary lp-btn" href={PLAN_HREF}>
          Plan my event
        </a>
      </nav>
    </header>
  );
}

/** The two ways in, the same everywhere on the page. */
export function Actions({ r, className = "lp-actions" }: { r: Rehearsal; className?: string }) {
  return (
    <div className={className}>
      <a className="btn btn--primary lp-btn" href={PLAN_HREF}>
        Plan my event
      </a>
      <a className="btn btn--secondary lp-btn" href={sampleHref(r.sampleId)}>
        Try a sample
      </a>
    </div>
  );
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) => {
  const t = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/**
 * The first screen: the promise in the lamp's light, and under it one object across the whole frame,
 * the sample's day laid along a tape against the hour the venue closes. The blade pulls out on load
 * and runs past the limit; the overflow is the part of the day that does not fit. All of it is read from a real run.
 */
export function Hero({ r }: { r: Rehearsal }) {
  const first = r.result.dayRun.first;
  const hold = r.hold;
  const holdBlock = hold ? blockAt(first.blocks, hold.at) : undefined;
  const blocks = first.blocks.filter((b) => b.kind !== "setup");
  const m = first.metrics;
  const origin = blocks.length ? toMin(blocks[0].actualStart) : 0;
  const span = (from: string, to: string) => {
    let d = toMin(to) - toMin(from);
    if (d < 0) d += 1440;
    return d;
  };
  const parts: MeasurePart[] = blocks.map((b) => ({
    key: b.id,
    label: b.title,
    value: span(b.actualStart, b.actualEnd),
    hold: b.id === holdBlock?.id || b.slip > 0,
  }));
  const limit = blocks.length ? span(blocks[0].actualStart, m.plannedFinish) : 0;
  const late = m.overtimeMinutes > 0;

  return (
    <section className="lp-hero" aria-labelledby="lp-h1">
      <FollowSpot />
      <div className="lp-hero__copy">
        <h1 className="lp-h1" id="lp-h1">
          Rehearse your event before it happens
        </h1>
        <p className="lp-lead">
          Tell Dry Run the date, the budget and the guests. Three agents write the budget, the day and a checklist, then run the day minute by minute, so you
          see where it runs past what you have while you can still fix it.
        </p>
        <Actions r={r} />
      </div>
      <div className="lp-hero__tape">
        <Measure
          size="hero"
          caption={`Sample: ${r.label}, the day as Dry Run first ran it`}
          parts={parts}
          limit={limit}
          limitLabel={`Venue until ${m.plannedFinish}`}
          format={(n) => `${Math.round(Math.abs(n))} min`}
          scaleFormat={(n) => hhmm(origin + n)}
          step={15}
          majorEvery={4}
          marks={hold ? [{ at: span(blocks[0].actualStart, hold.at), label: hold.title }] : []}
          verdict={
            late
              ? `Ends at ${m.actualFinish}: ${m.overtimeMinutes} min past closing${m.overtimeCost > 0 ? `, ${roundMoney(m.overtimeCost, r.currency)} in overtime` : ""}`
              : hold
                ? `Ends in time, but breaks at ${hold.at}`
                : undefined
          }
        />
      </div>
    </section>
  );
}
