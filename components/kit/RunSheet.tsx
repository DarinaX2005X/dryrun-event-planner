import type { ReactNode } from "react";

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
}

/**
 * The day by the clock, on the dark stage (not on paper): the run is a rehearsal happening now.
 * `at` is the row the playhead stands on; rows before it are past.
 * The playhead itself is a tungsten line across the row that is running.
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
              {r.fixed && <p className="run__break">{r.fixed}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
