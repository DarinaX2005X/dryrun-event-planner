import { Call, RunSheet, type RunRow } from "@/components/kit";
import type { DayCheck } from "@/lib/domain";
import { Reveal } from "./Reveal";
import { blockAt, lastSentence, type Landing } from "./story";

/**
 * The day played minute by minute: the sample's run sheet stood on end, the tape pulled down the hours
 * to the block where the day does not hold, and beside it every check the run applied, with its source.
 */
export function DayRun({ data }: { data: Landing }) {
  const { day, incidents } = data;
  const run = day.result.dayRun.first;
  const blocks = run.blocks.filter((b) => b.kind !== "setup");
  const breaks = new Map<string, string>();
  for (const i of incidents) {
    const b = blockAt(blocks, i.at);
    if (b && !breaks.has(b.id)) breaks.set(b.id, `At ${i.at}, ${lastSentence(i.evidence).replace(/^./, (c) => c.toLowerCase())} ${i.fix}`);
  }
  const rows: RunRow[] = blocks.map((b) => ({
    id: b.id,
    start: b.actualStart,
    end: b.actualEnd,
    title: b.title,
    who: b.slip > 0 ? `Runs ${b.slip} min over` : undefined,
    hold: breaks.get(b.id),
  }));
  const at = rows.find((r) => r.hold)?.id;
  const rank = (c: DayCheck) => (c.status === "blocker" ? 0 : c.status === "warning" ? 1 : 2);
  const checks = [...run.checks].sort((a, b) => rank(a) - rank(b));
  const holding = checks.filter((c) => c.status === "ok").length;
  const bad = checks.length - holding;
  const outcome =
    bad === 0
      ? `In this sample all ${checks.length} hold.`
      : `In this sample ${holding} of ${checks.length} hold, and the run marks ${bad === 1 ? "the one that does not" : `the ${bad} that do not`} at the minute it happens.`;

  return (
    <section className="lp-day" aria-labelledby="lp-day-h">
      <Reveal className="lp-day__sheet">
        <p className="lp-note">
          Sample: {day.label}, {run.metrics.peakOnSite} guests on site at the peak
        </p>
        <RunSheet rows={rows} at={at} label={`The day of the sample, ${day.label}, as Dry Run played it`} />
      </Reveal>

      <div className="lp-day__side">
        <h2 className="lp-h2" id="lp-day-h">
          Then the day is played minute by minute
        </h2>
        <p className="lp-text">
          The day run is plain code, not a guess. Guests arrive over time, drinks are ordered and poured, courses go out as fast as the staff allows and
          speeches run over. Every check compares the plan with a published norm or a stated rule of thumb. {outcome}
        </p>
        <ul className="lp-checks" id="numbers" aria-label="What the run checked">
          {checks.map((c) => (
            <li key={c.id} className={`lp-check lp-check--${c.status}`}>
              <Call kind={c.status === "ok" ? "go" : "hold"} word={c.label} />
              <p className="lp-check__detail">{c.detail}</p>
              <p className="lp-check__src">{c.source}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
