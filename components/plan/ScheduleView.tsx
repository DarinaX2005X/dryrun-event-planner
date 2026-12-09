import type { ScheduleDraft } from "@/lib/domain";
import { toMinutes } from "@/lib/tools/dates";
import { WhyNote } from "./WhyNote";

interface Props {
  schedule: ScheduleDraft;
  /** Version to compare against (first draft or the plan before a change); undefined hides the marks. */
  before?: ScheduleDraft;
}

/** Run of show as a timeline; the kids' track is shown inside the block it runs alongside. */
export function ScheduleView({ schedule, before }: Props) {
  const seq = schedule.blocks.filter((b) => b.kind !== "kids");
  const kids = schedule.blocks.filter((b) => b.kind === "kids");
  const old = (title: string) => before?.blocks.find((b) => b.title === title);

  return (
    <section className="part" aria-labelledby="schedule-title">
      <h3 id="schedule-title">Run of show</h3>
      <ol className="timeline">
        {seq.map((b) => {
          const o = old(b.title);
          const moved = o && (o.start !== b.start || o.end !== b.end);
          const added = before && !o;
          const parallel = kids.filter((k) => toMinutes(k.start) >= toMinutes(b.start) && toMinutes(k.start) < toMinutes(b.end));
          return (
            <li key={b.id} className={`slot slot-${b.kind}`}>
              <p className="slot-time">
                {moved ? (
                  <del>
                    {o.start}–{o.end}
                  </del>
                ) : null}
                <span>
                  {b.start}–{b.end}
                </span>
              </p>
              <div className="slot-body">
                <p className="slot-title">
                  {b.title}
                  {added ? <ins className="pen-note">added in review</ins> : null}
                </p>
                <p className="slot-owner">{b.owner}</p>
                {b.note ? <p className="slot-note">{b.note}</p> : null}
                {parallel.map((k) => (
                  <p key={k.id} className="slot-parallel">
                    Alongside, {k.start}–{k.end}: {k.title} ({k.owner})
                    {before && !old(k.title) ? <ins className="pen-note">added in review</ins> : null}
                  </p>
                ))}
                <WhyNote why={b.why} about={b.title} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
