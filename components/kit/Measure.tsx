import type { CSSProperties } from "react";
import { clockOrigin, scaleTicks } from "./scale";

/**
 * The Measure is Dry Run's object: one part of the plan laid along a measuring tape against its hard limit.
 * The budget's lines against the budget, the day's blocks against the end of the venue hire,
 * the checklist's lead times against the event date. The blade is pulled out to the measured length;
 * whatever runs past the red limit mark is the part of the plan that does not fit.
 * An earlier measurement stays on the tape as a dashed pencil line, so a fix is seen as a change of length.
 *
 * Everything drawn comes from the numbers passed in: graduations are real steps of the scale.
 * The same facts are in the DOM as text (figcaption and a list), so a reader of the markup gets them too.
 */
export interface MeasurePart {
  key: string;
  label: string;
  /** Length of this part in the unit of the tape (money, minutes, days). */
  value: number;
  /** This part is the one Devil's Advocate held: its name turns red. */
  hold?: boolean;
}

export interface MeasureProps {
  parts: MeasurePart[];
  /** The hard limit, in the same unit, measured from the start of the tape. */
  limit: number;
  /** What the limit is, said plainly: "Budget $18,000", "Venue until 23:00". */
  limitLabel: string;
  /** Formats an amount or a duration: money, "24 min". */
  format: (n: number) => string;
  /** Formats a position on the tape for the printed numerals, e.g. minutes since start to "18:00". Defaults to format. */
  scaleFormat?: (n: number) => string;
  /** One graduation every `step` units. Picked from the scale when omitted, with numerals on round sums. */
  step?: number;
  /** A numeral on every n-th graduation. Default 4 with a `step`, otherwise picked with it. */
  majorEvery?: number;
  /**
   * The scale's value at the start of the tape, in the tape's unit: 1025 for a day tape that starts at 17:05.
   * Graduations and numerals then sit on whole steps of the scale (18:00, 19:00) instead of whole steps from the start.
   * When omitted and `scaleFormat(0)` prints a clock time ("17:05"), it is read from there.
   */
  origin?: number;
  /** An earlier measured length (before a fix), left on the tape as a pencil line. */
  was?: number;
  wasLabel?: string;
  /** What is measured, e.g. "The budget, line by line". */
  caption: string;
  /** Override the verdict line; by default "Fits, $1,200 to spare" or "Runs $1,600 past the limit". */
  verdict?: string;
  /** "hero" is the large blade for the first screen and the result; "row" sits inside a part. */
  size?: "hero" | "row";
  /** Points where something breaks inside the length (the bar line at 17:10): a red cut through the blade with its words below. */
  marks?: { at: number; label: string }[];
  /** Hide the part names above the blade (a narrow place). */
  bare?: boolean;
  /** Draw the tape's case at the start of the blade, with the Dry Run mark printed on it. For a hero tape with room at its left. */
  housing?: boolean;
  className?: string;
}

/**
 * The tape's case, seen from above like the blade: a steel housing with the Dry Run mark on its hub
 * and the blade leaving through the mouth at its right. The blade spans y 25 to 115 of the 140 units.
 */
function Housing() {
  return (
    <svg className="measure__housing" viewBox="0 0 124 140" aria-hidden="true">
      <rect className="measure__housing-body" x="2" y="2" width="116" height="136" rx="24" />
      <rect className="measure__housing-face" x="12" y="12" width="96" height="116" rx="16" />
      <circle className="measure__housing-hub" cx="58" cy="70" r="28" />
      <g className="measure__housing-mark" transform="translate(42 54)">
        <rect x="2.5" y="9" width="2.8" height="15" rx="0.8" />
        <path fillRule="evenodd" d="M5.3 12h17.2v9H5.3Z M9 12h1.6v3.4H9Z M13.2 12h1.8v4.8h-1.8Z M17.6 12h1.6v3.4h-1.6Z" />
        <rect x="25.8" y="4" width="3" height="24" rx="1" />
      </g>
      <rect className="measure__housing-mouth" x="110" y="21" width="14" height="98" rx="3" />
      <rect className="measure__housing-lock" x="30" y="-1" width="34" height="9" rx="3" />
    </svg>
  );
}

export function Measure({
  parts,
  limit,
  limitLabel,
  format,
  scaleFormat,
  step,
  majorEvery,
  origin,
  was,
  wasLabel,
  caption,
  verdict,
  size = "row",
  marks = [],
  bare,
  housing,
  className,
}: MeasureProps) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const over = total - limit;
  const fits = over <= 1e-6;
  const max = Math.max(limit, total, was ?? 0) * 1.08 || 1;
  const pct = (n: number) => (Math.min(Math.max(n / max, 0), 1) * 100).toFixed(3) + "%";
  const sf = scaleFormat ?? format;
  // The hook at the end, the limit line and the cuts are drawn across the blade; a numeral on top of one is hidden.
  const ticks = scaleTicks({
    max,
    origin: origin ?? (scaleFormat ? clockOrigin(scaleFormat(0)) : undefined),
    step,
    majorEvery,
    obstacles: [total, limit, ...marks.map((k) => k.at)],
  });

  const segs = parts.map((p, i) => ({ ...p, start: parts.slice(0, i).reduce((s, q) => s + q.value, 0) }));

  // Nothing to spare is not "0 min left": the blade ends right on the limit line, and the words say that.
  const flush = Math.abs(over) < 1e-6;
  const said = verdict ?? (flush ? "Exactly to the limit" : fits ? `Fits, ${format(-over)} to spare` : `Runs ${format(over)} past the limit`);
  const style = {
    "--m-len": pct(Math.min(total, limit)),
    "--m-total": pct(Math.max(total, limit)),
    "--m-end": pct(total),
    "--m-limit": pct(limit),
    "--m-over": fits ? "0%" : pct(over),
    "--m-was": was !== undefined ? pct(was) : "0%",
  } as CSSProperties;

  return (
    <figure
      className={[
        "measure",
        `measure--${size}`,
        fits ? "measure--fit" : "measure--over",
        was !== undefined && "measure--was",
        marks.length > 0 && "measure--marks",
        bare && "measure--bare",
        housing && "measure--housing",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <figcaption className="measure__head">
        <span className="measure__caption">{caption}</span>
        <span className={`measure__verdict measure__verdict--${fits ? "fit" : "over"}`}>{said}</span>
      </figcaption>
      <div className="measure__rule" style={style} aria-hidden="true">
        <div className="measure__track">
          {housing && <Housing />}
          <span className="measure__blade" />
          {!fits && <span className="measure__over" />}
          <span className="measure__hook" />
          {segs.slice(1).map((s) => (
            <span key={s.key} className="measure__joint" style={{ left: pct(s.start) }} />
          ))}
          {ticks.map((t) => {
            const num = t.major ? sf(t.at) : "";
            return (
              <span
                key={t.at}
                className={`measure__tick${t.major ? " measure__tick--major" : ""}${t.at > total ? " measure__tick--off" : ""}`}
                style={{ left: pct(t.at) }}
              >
                {t.major && (
                  <span
                    className={`measure__num${t.alt ? " measure__num--alt" : ""}`}
                    style={{ "--num-len": num.length, "--room-l": t.roomLeft.toFixed(4), "--room-r": t.roomRight.toFixed(4) } as CSSProperties}
                  >
                    {num}
                  </span>
                )}
              </span>
            );
          })}
          {!bare &&
            segs.map((s) =>
              s.value / max > 0.07 ? (
                <span key={s.key} className={`measure__seg${s.hold ? " measure__seg--hold" : ""}`} style={{ left: pct(s.start), maxWidth: pct(s.value) }}>
                  {s.label}
                </span>
              ) : null,
            )}
          <span className="measure__limit">
            <span className="measure__limitlab">{limitLabel}</span>
          </span>
          {marks.map((k) => (
            <span key={k.at + k.label} className="measure__cut" style={{ left: pct(k.at) }}>
              <span className="measure__cutlab">{k.label}</span>
            </span>
          ))}
          {was !== undefined && (
            <>
              <span className="measure__was" />
              {wasLabel && <span className="measure__waslab">{wasLabel}</span>}
            </>
          )}
          {size === "hero" && <span className="measure__end">{flush ? "On the line" : fits ? format(-over) + " left" : "+" + format(over)}</span>}
        </div>
      </div>
      <ul className="sr-only">
        {parts.map((p) => (
          <li key={p.key}>
            {p.label}: {format(p.value)}
            {p.hold ? ", sent back" : ""}
          </li>
        ))}
        <li>
          {limitLabel}. Total {format(total)}. {said}.
        </li>
        {marks.map((k) => (
          <li key={k.at + k.label}>{k.label}</li>
        ))}
        {was !== undefined && <li>Before the fix: {wasLabel ?? format(was)}</li>}
      </ul>
    </figure>
  );
}
