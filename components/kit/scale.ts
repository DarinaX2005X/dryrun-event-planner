/**
 * The graduations of a Measure. Pure arithmetic, kept apart from the component so it can be tested.
 *
 * Graduations sit on whole steps of the real scale, not of the tape: a day whose tape starts at 17:05
 * gets its numerals at 18:00 and 19:00, a budget gets them at round sums.
 */

export interface ScaleTick {
  /** Position from the start of the tape, in the tape's unit. */
  at: number;
  /** A main graduation, the one that carries a numeral. */
  major: boolean;
  /** Every other main graduation by scale value (19:00, 21:00…), dropped first on a narrow screen. */
  alt: boolean;
  /** Free room to the nearest hook, limit line or cut on the left and on the right, as a share of the tape (9 when there is none). */
  roomLeft: number;
  roomRight: number;
}

export interface ScaleOptions {
  /** Length of the tape, in its unit. */
  max: number;
  /** The scale's value at the start of the tape, e.g. 1025 for a day that starts at 17:05 (minutes since midnight). */
  origin?: number;
  /** One graduation every `step` units. Picked from the scale when omitted. */
  step?: number;
  /** A numeral on every n-th graduation. */
  majorEvery?: number;
  /** Things drawn across the blade that a numeral must not sit on: the hook at the end, the limit line, cuts. */
  obstacles?: number[];
}

const NONE = 9;

/** A round main interval near `raw` (1, 2, 2.5 or 5 times a power of ten) and how many graduations divide it. */
function roundMajor(raw: number): { major: number; every: number } {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  if (m <= 1) return { major: p, every: 5 };
  if (m <= 2) return { major: 2 * p, every: 4 };
  if (m <= 2.5) return { major: 2.5 * p, every: 5 };
  if (m <= 5) return { major: 5 * p, every: 5 };
  return { major: 10 * p, every: 5 };
}

/** Reads the start of a clock scale from its printed form: "17:05" is minute 1025 of the day. Anything else has no clock origin. */
export function clockOrigin(printed: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(printed.trim());
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

export function scaleTicks({ max, origin = 0, step, majorEvery, obstacles = [] }: ScaleOptions): ScaleTick[] {
  if (!(max > 0)) return [];
  let st: number;
  let every: number;
  if (step && step > 0) {
    st = step;
    every = majorEvery ?? 4;
  } else {
    const r = roundMajor(max / 7);
    every = majorEvery ?? r.every;
    st = r.major / every;
  }
  every = Math.max(1, Math.round(every));
  // A tape never carries more than a few hundred graduations.
  while (max / st > 400) st *= 2;

  const out: ScaleTick[] = [];
  // Graduation k sits at the scale value k * st; on the tape that is k * st - origin.
  const first = Math.floor(origin / st + 1e-9) + 1;
  for (let k = first; ; k++) {
    const at = k * st - origin;
    if (at >= max - 1e-9) break;
    if (at <= 1e-9) continue;
    let left = NONE;
    let right = NONE;
    for (const o of obstacles) {
      const d = (o - at) / max;
      if (d >= 0) right = Math.min(right, d);
      else left = Math.min(left, -d);
    }
    const major = k % every === 0;
    out.push({ at: Math.round(at * 1e6) / 1e6, major, alt: major && (k / every) % 2 !== 0, roomLeft: left, roomRight: right });
  }
  return out;
}
