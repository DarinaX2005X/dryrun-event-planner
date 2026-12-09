import type { ReactNode } from "react";
import { Reason, type WhyLike } from "./Reason";

export interface RunRow {
  id: string;
  start: string; // HH:MM
  end?: string;
  title: string;
  who?: string;
  /** Where the run stopped: the evidence in numbers. */
  hold?: ReactNode;
  /** Fixed after a hold: what changed. */
  fixed?: ReactNode;
  /** "Why?" under the block: which agent placed it and why. */
  why?: WhyLike;
}

/**
 * The day by the clock: the tape stood on end along the times. The blade is pulled down to the
 * block that is running (`at`), blocks above it are past. Where the day breaks, the rail turns red
 * at that block and the row says why in numbers.
 */
export function RunSheet({ rows, at, label = "The day, hour by hour" }: { rows: RunRow[]; at?: string; label?: string }) {
  const atIndex = at ? rows.findIndex((r) => r.id === at) : -1;
  return (
    <ol className="run" aria-label={label}>
      {rows.map((r, i) => {
        const state = r.hold ? "hold" : i === atIndex ? "now" : atIndex > -1 && i < atIndex ? "past" : "";
        return (
          <li key={r.id} className={`run__row${state ? ` run__row--${state}` : ""}`} aria-current={i === atIndex ? "time" : undefined}>
            {i === atIndex && <span className="run__head" aria-hidden="true" />}
            <span className="run__time">
              {r.start}
              {r.end && <span className="run__end">until {r.end}</span>}
            </span>
            <div>
              <div className="run__what">{r.title}</div>
              {r.who && <div className="run__who">{r.who}</div>}
              {r.hold && (
                <p className="run__break">
                  <strong>Breaks here. </strong>
                  {r.hold}
                </p>
              )}
              {r.fixed && <p className="run__fixed">{r.fixed}</p>}
              {r.why && <Reason why={r.why} about={r.title} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
