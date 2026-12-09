import { Brand, Call, RunSheet, type RunRow } from "@/components/kit";
import { FollowSpot } from "./FollowSpot";
import { blockAt, lastSentence, roundMoney, sampleHref, type Rehearsal } from "./story";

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

/** The first screen: the promise on the left, the day of a sample event stopping on Hold on the right. */
export function Hero({ r }: { r: Rehearsal }) {
  const first = r.result.dayRun.first;
  const hold = r.hold;
  const holdBlock = hold ? blockAt(first.blocks, hold.at) : undefined;
  const blocks = first.blocks.filter((b) => b.kind !== "setup");
  const at = Math.max(0, holdBlock ? blocks.findIndex((b) => b.id === holdBlock.id) : 0);
  const from = Math.max(0, Math.min(at - 2, blocks.length - 4));
  const rows: RunRow[] = blocks.slice(from, from + 4).map((b) => ({
    id: b.id,
    start: b.actualStart,
    end: b.actualEnd,
    title: b.title,
    who: b.slip > 0 ? `Planned for ${b.plannedStart}` : undefined,
    hold:
      hold && b.id === holdBlock?.id ? (
        <>
          {hold.title}. {lastSentence(hold.evidence)}
        </>
      ) : undefined,
  }));
  const m = first.metrics;

  return (
    <section className="lp-hero" aria-labelledby="lp-h1">
      <FollowSpot />
      <div className="lp-hero__body">
        <div className="lp-hero__copy">
          <h1 className="lp-h1" id="lp-h1">
            Rehearse your event before it happens
          </h1>
          <p className="lp-lead">
            Tell Dry Run the date, the budget and how many guests are coming. Three agents write the budget, the day and a checklist, catch each other&apos;s
            mistakes and then run your day minute by minute, so you see where it breaks while you can still fix it.
          </p>
          <Actions r={r} />
        </div>

        <figure className="lp-hero__run" aria-labelledby="lp-hero-cap">
          <figcaption id="lp-hero-cap" className="lp-cap">
            {hold && <Call kind="hold" word={`Hold at ${hold.at}`} />}
            <span>Sample: {r.label}</span>
          </figcaption>
          <div className="lp-run lp-run--hero">
            <RunSheet rows={rows} at={holdBlock?.id} label={`The day of the sample, ${r.label}, as Dry Run ran it`} />
          </div>
          {m.overtimeCost > 0 ? (
            <div className="lp-hero__cost">
              <p className="lp-hero__money display">{roundMoney(m.overtimeCost, r.currency)}</p>
              <p className="lp-hero__why">
                in venue overtime if nothing changes: the day ends at {m.actualFinish} instead of {m.plannedFinish}.
              </p>
            </div>
          ) : (
            hold && (
              <div className="lp-hero__cost">
                <p className="lp-hero__why">{hold.fix}</p>
              </div>
            )
          )}
        </figure>
      </div>
    </section>
  );
}
