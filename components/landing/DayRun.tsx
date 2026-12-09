import { Call, RunSheet, type RunRow } from "@/components/kit";
import type { DayCheck } from "@/lib/domain";
import { Reveal } from "./Reveal";
import { blockAt, lastSentence, type Landing } from "./story";

/** How many checks are written out in full; the rest that hold are named in one line under them. */
const CHECKS_SHOWN = 5;
const NO_SOURCE = /^rule of thumb/i;

/**
 * The day played minute by minute: the sample's run sheet stood on end, the tape pulled down the hours
 * to the block where the day breaks or runs tight, and beside it the checks the run applied, with their sources.
 */
export function DayRun({ data }: { data: Landing }) {
  const { day, incidents } = data;
  const run = day.result.dayRun.first;
  const blocks = run.blocks.filter((b) => b.kind !== "setup");
  const breaks = new Map<string, string>();
  const tight = new Map<string, string>();
  for (const i of incidents) {
    const b = blockAt(blocks, i.at);
    const into = i.severity === "blocker" ? breaks : tight;
    if (b && !into.has(b.id)) into.set(b.id, `At ${i.at}, ${lastSentence(i.evidence).replace(/^./, (c) => c.toLowerCase())} ${i.fix}`);
  }
  const rows: RunRow[] = blocks.map((b) => ({
    id: b.id,
    start: b.actualStart,
    end: b.actualEnd,
    title: b.title,
    who: b.slip > 0 ? `Runs ${b.slip} min over` : undefined,
    hold: breaks.get(b.id),
    warn: breaks.has(b.id) ? undefined : tight.get(b.id),
  }));
  const at = (rows.find((r) => r.hold) ?? rows.find((r) => r.warn))?.id;

  // What does not hold comes first, then the checks that stand on a published source, then the rules of thumb.
  const rank = (c: DayCheck) => (c.status === "blocker" ? 0 : c.status === "warning" ? 1 : NO_SOURCE.test(c.source) ? 3 : 2);
  const checks = [...run.checks].sort((a, b) => rank(a) - rank(b));
  const shown = checks.slice(0, Math.max(CHECKS_SHOWN, checks.filter((c) => c.status !== "ok").length));
  const rest = checks.slice(shown.length);
  const anyRule = shown.some((c) => NO_SOURCE.test(c.source)) || rest.some((c) => NO_SOURCE.test(c.source));

  const broken = checks.filter((c) => c.status === "blocker").length;
  const close = checks.filter((c) => c.status === "warning").length;
  const holding = checks.length - broken - close;
  const bad = [broken > 0 ? `${count(broken, "breaks", "break")} the day` : "", close > 0 ? `${count(close, "runs", "run")} tight` : ""]
    .filter(Boolean)
    .join(" and ");
  const outcome =
    broken + close === 0
      ? `In this sample all ${checks.length} hold.`
      : `In this sample ${holding} of ${checks.length} hold, ${bad}, and the run marks ${broken + close === 1 ? "it at the minute it happens" : "each at the minute it happens"}.`;
  const other = data.back && data.back.sampleId !== day.sampleId;

  return (
    <section className="lp-day" aria-labelledby="lp-day-h">
      <Reveal className="lp-day__sheet">
        <p className="lp-note">Sample: {day.label}. The day as Dry Run played it, minute by minute</p>
        <RunSheet rows={rows} at={at} label={`The day of the sample, ${day.label}, as Dry Run played it`} />
      </Reveal>

      <div className="lp-day__side">
        <h2 className="lp-h2" id="lp-day-h">
          Then the day is played minute by minute
        </h2>
        <p className="lp-text">
          {other && `Back to the ${day.label.replace(/,.*$/, "").toLowerCase()} from the top of the page. `}The day run is plain code, not a guess. Guests
          arrive over time, drinks are ordered and poured, courses go out as fast as the staff allows and speeches run over. Every check compares the plan with
          a published norm or a stated rule of thumb. {outcome}
        </p>
        <ul className="lp-checks" id="numbers" aria-label="What the run checked">
          {shown.map((c) => (
            <li key={c.id} className={`lp-check lp-check--${c.status}`}>
              <Call kind={c.status === "ok" ? "go" : c.status === "warning" ? "standby" : "hold"} word={c.label} />
              <p className="lp-check__detail">{c.detail}</p>
              {!NO_SOURCE.test(c.source) && <p className="lp-check__src">{c.source}</p>}
            </li>
          ))}
        </ul>
        {rest.length > 0 && (
          <p className="lp-checks__rest">
            {rest.length === 1 ? "One more holds" : `${rest.length} more hold`}: {list(rest.map((c) => c.label))}.
          </p>
        )}
        {anyRule && <p className="lp-note">Where no published norm exists, the check uses a rule of thumb from event practice and says so in the plan.</p>}
      </div>
    </section>
  );
}

const count = (n: number, one: string, many: string) => (n === 1 ? `one ${one}` : `${n} ${many}`);

function list(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
