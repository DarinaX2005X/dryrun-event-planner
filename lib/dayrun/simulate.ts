import type { BudgetDraft, DayBlockRun, DayIncident, DayRun, DaySlice, EventInput, ScheduleBlock, ScheduleDraft, Staffing } from "../domain";
import { money } from "../context";
import { PROFILES, toLocal } from "../profiles";
import { toMinutes } from "../tools/dates";
import {
  ARRIVAL,
  BAR_FACTOR,
  BAR_WAIT_BLOCK,
  BAR_WAIT_WARN,
  BUFFET_EAT_MINUTES,
  BUFFET_PER_LINE_MINUTE,
  CHECKIN_MIN_GUESTS,
  CHECKIN_PER_MINUTE,
  CHECKIN_TYPES,
  CHECKIN_WAIT_BLOCK,
  CHECKIN_WAIT_WARN,
  DRINKS,
  EARLY_LEAVERS,
  GRAB_EAT_MINUTES,
  GRAB_PER_LINE_MINUTE,
  GUESTS_PER_BARTENDER,
  GUESTS_PER_SERVER,
  NORMS,
  OVERRUN_MIN,
  OVERRUN_PATTERN,
  OVERRUN_SHARE,
  OVERTIME_MULTIPLIER,
  PLATED_COURSES,
  PLATED_EAT_MINUTES,
  PLATES_PER_SERVER_MINUTE,
  POURS_PER_MINUTE,
  SERVICE,
  STAFF_RATE_USD,
} from "./norms";

/**
 * Run the day. A deterministic, minute-by-minute simulation of the event day
 * on the approved run of show: guests arrive on a realistic curve, queue at
 * check-in and at the bar (fluid queues: orders in, pours out), the meal takes
 * as long as the staffing allows, speeches overrun, and delays stack wherever
 * the schedule has no buffer. Same plan in, same day out.
 */

export const SLICE_MINUTES = 5;

/** HH:MM that wraps past midnight ("00:10") instead of clamping, so an overrun into the night shows its real time. */
export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** What a venue typically includes before anyone checks it against the crowd. */
export function basicStaffing(input: EventInput): Staffing {
  return {
    bartenders: 1,
    checkin: needsCheckin(input) ? 1 : 0,
    servers: Math.max(1, Math.ceil(input.guests / GUESTS_PER_SERVER.buffet)),
    buffetLines: 1,
    service: SERVICE[input.eventType],
    why: {
      agent: "workhorse",
      reason: "The venue's standard package: one bartender, one check-in desk, one buffet line and a server per 20 guests. Not yet checked against this crowd.",
    },
  };
}

export function needsCheckin(input: EventInput): boolean {
  return CHECKIN_TYPES.has(input.eventType) && input.guests >= CHECKIN_MIN_GUESTS;
}

/** Main sequence: everything except the parallel kids' track and the weather call, in time order. */
export function mainSequence(blocks: ScheduleBlock[]): ScheduleBlock[] {
  return blocks.filter((b) => b.kind !== "kids" && b.kind !== "weather").sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
}

/**
 * The block where the main meal is served. A plan can tag drinks or a cocktail hour as "meal" too,
 * so a block named like a meal wins, then the longest meal block.
 */
export function mainMeal(main: ScheduleBlock[]): ScheduleBlock | undefined {
  const meals = main.filter((b) => b.kind === "meal");
  const len = (b: ScheduleBlock) => toMinutes(b.end) - toMinutes(b.start);
  const named = meals.filter((b) => /dinner|lunch|brunch|supper|meal|banquet|buffet|food|pizza/i.test(b.title));
  const pool = named.length ? named : meals;
  return pool.reduce<ScheduleBlock | undefined>((a, b) => (!a || len(b) > len(a) ? b : a), undefined);
}

/** Minutes the meal needs with this staffing, from first plate to cleared tables. */
export function mealMinutes(guests: number, s: Staffing): { total: number; serve: number } {
  if (s.service === "plated") {
    const serve = Math.ceil(guests / (Math.max(1, s.servers) * PLATES_PER_SERVER_MINUTE));
    return { serve, total: PLATED_COURSES * (serve + PLATED_EAT_MINUTES) };
  }
  const rate = s.service === "grab" ? GRAB_PER_LINE_MINUTE : BUFFET_PER_LINE_MINUTE;
  const eat = s.service === "grab" ? GRAB_EAT_MINUTES : BUFFET_EAT_MINUTES;
  const serve = Math.ceil(guests / (Math.max(1, s.buffetLines) * rate));
  return { serve, total: serve + eat };
}

/** Typical overrun of a block in minutes (speeches, ceremonies, awards). */
export function overrunOf(b: Pick<ScheduleBlock, "title" | "kind" | "start" | "end">): number {
  if (b.kind !== "program" || !OVERRUN_PATTERN.test(b.title)) return 0;
  const len = toMinutes(b.end) - toMinutes(b.start);
  return Math.max(OVERRUN_MIN, Math.round(len * OVERRUN_SHARE));
}

interface Arrivals {
  doors: number;
  window: number;
  /** People arriving in each minute from `from`. */
  perMinute: Map<number, number>;
}

function arrivalsFor(input: EventInput, main: ScheduleBlock[]): Arrivals {
  const firstGuestBlock = main.find((b) => b.kind !== "setup");
  const doors = firstGuestBlock ? toMinutes(firstGuestBlock.start) : toMinutes(input.startTime);
  const firstLen = firstGuestBlock ? toMinutes(firstGuestBlock.end) - toMinutes(firstGuestBlock.start) : 30;
  const window = firstGuestBlock && (firstGuestBlock.kind === "guests" || firstGuestBlock.kind === "meal") ? Math.min(60, Math.max(15, firstLen)) : 20;
  const perMinute = new Map<number, number>();
  const spread = (from: number, minutes: number, people: number) => {
    for (let m = 0; m < minutes; m++) perMinute.set(from + m, (perMinute.get(from + m) ?? 0) + people / minutes);
  };
  spread(doors - ARRIVAL.earlyMinutes, ARRIVAL.earlyMinutes, input.guests * ARRIVAL.early);
  spread(doors, window, input.guests * ARRIVAL.onTime);
  spread(doors + window, ARRIVAL.lateMinutes, input.guests * ARRIVAL.late);
  return { doors, window, perMinute };
}

/** Fluid queue: `demand(t)` arrivals into a server of `capacity` per minute. Returns queue and wait for each minute. */
function runQueue(from: number, to: number, demand: (t: number) => number, capacity: number) {
  const queue = new Map<number, number>();
  const wait = new Map<number, number>();
  let q = 0;
  for (let t = from; t <= to; t++) {
    q = Math.max(0, q + demand(t) - capacity);
    queue.set(t, q);
    wait.set(t, capacity > 0 ? q / capacity : q > 0 ? Infinity : 0);
  }
  return { queue, wait };
}

function peak(wait: Map<number, number>): { value: number; at: number } {
  let best = { value: 0, at: -1 };
  for (const [t, w] of wait) if (w > best.value + 1e-9) best = { value: w, at: t };
  return best;
}

interface Timeline {
  from: number;
  to: number;
  arrivals: Arrivals;
  arrivedBy: (t: number) => number;
  leftBy: (t: number) => number;
  blockAt: (t: number) => DayBlockRun | undefined;
}

function barDemand(input: EventInput, tl: Timeline) {
  const norm = DRINKS[input.eventType];
  return (t: number) => {
    const block = tl.blockAt(t);
    const factor = block ? (BAR_FACTOR[block.kind] ?? 0) : 0;
    if (factor === 0) return 0;
    const onSite = Math.max(0, tl.arrivedBy(t) - tl.leftBy(t));
    const recent = Math.min(onSite, tl.arrivedBy(t) - tl.arrivedBy(t - 60));
    return factor * ((recent * norm.firstHour) / 60 + ((onSite - recent) * norm.perHour) / 60);
  };
}

/** Smallest number of bartenders that keeps the bar wait at or under the warning level. */
export function bartendersNeeded(input: EventInput, tl: Timeline): number {
  // Demand does not depend on the staff count, so it is computed once for the whole search.
  const raw = barDemand(input, tl);
  const memo = new Map<number, number>();
  for (let t = tl.from; t <= tl.to; t++) memo.set(t, raw(t));
  const demand = (t: number) => memo.get(t) ?? 0;
  for (let n = 1; n <= 60; n++) {
    if (peak(runQueue(tl.from, tl.to, demand, n * POURS_PER_MINUTE).wait).value <= BAR_WAIT_WARN) return n;
  }
  return 60;
}

/** Smallest number of check-in stations that keeps the wait at or under the warning level. */
export function checkinNeeded(tl: Timeline): number {
  const demand = (t: number) => tl.arrivals.perMinute.get(t) ?? 0;
  for (let n = 1; n <= 40; n++) {
    if (peak(runQueue(tl.from, tl.to, demand, n * CHECKIN_PER_MINUTE).wait).value <= CHECKIN_WAIT_WARN) return n;
  }
  return 40;
}

export interface SimOptions {
  round?: number;
  staffing?: Staffing;
}

export function simulateDay(input: EventInput, schedule: ScheduleDraft, budget: BudgetDraft | undefined, opts: SimOptions = {}): DayRun {
  return simulateCore(input, schedule, budget, opts).run;
}

function simulateCore(input: EventInput, schedule: ScheduleDraft, budget: BudgetDraft | undefined, opts: SimOptions): { run: DayRun; tl: Timeline } {
  const staffing = opts.staffing ?? schedule.staffing ?? basicStaffing(input);
  const cur = input.currency;
  const main = mainSequence(schedule.blocks);
  const arrivals = arrivalsFor(input, main);
  const checkinOn = needsCheckin(input) && staffing.checkin > 0;

  // Check-in queue depends only on arrivals.
  const allStart = Math.min(...schedule.blocks.map((b) => toMinutes(b.start)), arrivals.doors - ARRIVAL.earlyMinutes);
  const plannedEnd = Math.max(...main.map((b) => toMinutes(b.end)));
  const checkin = checkinOn ? runQueue(allStart, plannedEnd + 240, (t) => arrivals.perMinute.get(t) ?? 0, staffing.checkin * CHECKIN_PER_MINUTE) : undefined;

  // Blocks as they really run: overruns, the meal at the speed the staff allows, check-in spilling into the program.
  const meal = mealMinutes(input.guests, staffing);
  const mealBlock = mainMeal(main);
  const runs: DayBlockRun[] = [];
  /** Same blocks in plain minutes (may pass 1440), which is what all timing below uses. */
  const spans: { run: DayBlockRun; s: number; e: number }[] = [];
  let prevEnd = -Infinity;
  for (const b of main) {
    const ps = toMinutes(b.start);
    const pe = toMinutes(b.end);
    const len = pe - ps;
    let start = Math.max(ps, prevEnd);
    const causes: string[] = [];
    if (start > ps) causes.push(`starts ${start - ps} min late because the block before ran over`);
    if (checkin && b.kind === "program" && ps <= arrivals.doors + arrivals.window + ARRIVAL.lateMinutes && ps >= arrivals.doors) {
      const stuck = checkin.queue.get(ps) ?? 0;
      if (stuck >= 1) {
        const delay = Math.min(30, Math.ceil(stuck / (staffing.checkin * CHECKIN_PER_MINUTE)));
        if (start < ps + delay) {
          start = ps + delay;
          causes.push(`${Math.round(stuck)} guests are still in the check-in line`);
        }
      }
    }
    let duration = len;
    if (b === mealBlock && meal.total > len) {
      duration = meal.total;
      causes.push(`the meal needs ${meal.total} min with ${staffingPhrase(staffing)}`);
    }
    const over = overrunOf(b);
    if (over > 0) {
      duration += over;
      causes.push(`live program like this usually runs ${over} min over`);
    }
    const end = start + duration;
    const own = causes.filter((c) => !c.startsWith("starts "));
    const r: DayBlockRun = {
      id: b.id,
      title: b.title,
      kind: b.kind,
      plannedStart: b.start,
      plannedEnd: b.end,
      actualStart: clock(start),
      actualEnd: clock(end),
      slip: Math.max(0, end - pe),
      cause: end > pe ? causes.join("; ") : undefined,
      rootCause: own.length ? own.join("; ") : undefined,
    };
    runs.push(r);
    spans.push({ run: r, s: start, e: end });
    prevEnd = end;
  }
  const actualFinish = prevEnd;
  const from = allStart;
  const to = Math.max(actualFinish, plannedEnd);

  // Departures: some guests leave during the last hour of the program, the rest at wrap-up.
  const wrap = [...spans].reverse().find((x) => x.run.kind === "wrap");
  const lastProgram = [...spans].reverse().find((x) => x.run.kind !== "wrap" && x.run.kind !== "setup");
  const leaveStart = lastProgram ? Math.max(lastProgram.s, lastProgram.e - 60) : to;
  const leaveEnd = lastProgram ? lastProgram.e : to;
  const wrapStart = wrap ? wrap.s : leaveEnd;
  // Cumulative arrivals by minute, so "arrived by t" is a lookup.
  const arrivalMinutes = [...arrivals.perMinute.keys()];
  const firstArrival = Math.min(...arrivalMinutes);
  const lastArrival = Math.max(...arrivalMinutes);
  const cumulative: number[] = [];
  for (let m = firstArrival, s = 0; m <= lastArrival; m++) cumulative.push((s += arrivals.perMinute.get(m) ?? 0));
  const arrivedBy = (t: number) => (t < firstArrival ? 0 : t >= lastArrival ? cumulative[cumulative.length - 1] : cumulative[t - firstArrival]);
  const totalArrived = input.guests;
  const leftBy = (t: number) => {
    let s = 0;
    if (t >= leaveStart && leaveEnd > leaveStart) s += totalArrived * EARLY_LEAVERS * Math.min(1, (t - leaveStart) / (leaveEnd - leaveStart));
    if (t >= wrapStart) s += totalArrived * (1 - EARLY_LEAVERS) * Math.min(1, (t - wrapStart + 1) / 15);
    return Math.min(totalArrived, s);
  };
  const blockAt = (t: number) => spans.find((x) => x.s <= t && t < x.e)?.run;
  const tl: Timeline = { from, to, arrivals, arrivedBy, leftBy, blockAt };

  const bar = runQueue(from, to, barDemand(input, tl), staffing.bartenders * POURS_PER_MINUTE);
  const barPeak = peak(bar.wait);
  const checkinPeak = checkin ? peak(checkin.wait) : { value: 0, at: -1 };

  const slices: DaySlice[] = [];
  let peakOnSite = 0;
  for (let t = from; t <= to; t += SLICE_MINUTES) {
    const block = blockAt(t);
    const arrived = arrivedBy(t);
    const left = leftBy(t);
    const onSite = Math.max(0, arrived - left);
    peakOnSite = Math.max(peakOnSite, onSite);
    slices.push({
      at: clock(t),
      activity: block?.title ?? (t < arrivals.doors ? "Before doors" : "Between blocks"),
      blockId: block?.id,
      arrived: Math.round(arrived),
      left: Math.round(left),
      onSite: Math.round(onSite),
      barQueue: Math.round(bar.queue.get(t) ?? 0),
      barWait: Math.round(bar.wait.get(t) ?? 0),
      checkinQueue: Math.round(checkin?.queue.get(t) ?? 0),
      checkinWait: Math.round(checkin?.wait.get(t) ?? 0),
    });
  }

  // Money: venue overtime and day-of staff.
  const venue = budget?.lines.filter((l) => l.category === "venue").reduce((s, l) => s + l.amount, 0) ?? 0;
  const venueHours = Math.max(1, (plannedEnd - allStart) / 60);
  const overtimeMinutes = Math.max(0, actualFinish - plannedEnd);
  const overtimeCost = Math.round(((venue / venueHours) * OVERTIME_MULTIPLIER * overtimeMinutes) / 60);
  const barHours = Math.max(1, (leaveEnd - arrivals.doors) / 60);
  const checkinHours = checkinOn ? (arrivals.window + ARRIVAL.lateMinutes + ARRIVAL.earlyMinutes) / 60 : 0;
  const staffCost = Math.round(
    toLocal(STAFF_RATE_USD.bartender, cur) * staffing.bartenders * Math.ceil(barHours) +
      toLocal(STAFF_RATE_USD.checkin, cur) * staffing.checkin * Math.ceil(checkinHours),
  );

  const run: DayRun = {
    round: opts.round ?? 1,
    staffing,
    slices,
    blocks: runs,
    metrics: {
      peakOnSite: Math.round(peakOnSite),
      peakBarWait: Math.round(barPeak.value),
      peakBarWaitAt: barPeak.at >= 0 ? clock(barPeak.at) : "",
      peakCheckinWait: Math.round(checkinPeak.value),
      peakCheckinWaitAt: checkinPeak.at >= 0 ? clock(checkinPeak.at) : "",
      mealNeeded: mealBlock ? meal.total : 0,
      mealPlanned: mealBlock ? toMinutes(mealBlock.end) - toMinutes(mealBlock.start) : 0,
      plannedFinish: clock(plannedEnd),
      actualFinish: clock(actualFinish),
      overtimeMinutes,
      overtimeCost,
      staffCost,
    },
    incidents: [],
    norms: NORMS,
  };
  run.incidents = findIncidents(input, run, budget, tl, bar, checkin, meal, { bar: barPeak.at, checkin: checkinPeak.at }, mealBlock?.id);
  return { run, tl };
}

function staffingPhrase(s: Staffing): string {
  if (s.service === "plated") return `${s.servers} server${s.servers === 1 ? "" : "s"} for plated service`;
  return `${s.buffetLines} ${s.service === "grab" ? "serving" : "buffet"} line${s.buffetLines === 1 ? "" : "s"}`;
}

function findIncidents(
  input: EventInput,
  run: DayRun,
  budget: BudgetDraft | undefined,
  tl: Timeline,
  bar: ReturnType<typeof runQueue>,
  checkin: ReturnType<typeof runQueue> | undefined,
  meal: { total: number; serve: number },
  peaks: { bar: number; checkin: number },
  mealId: string | undefined,
): DayIncident[] {
  const out: DayIncident[] = [];
  const m = run.metrics;
  const s = run.staffing;
  const cur = input.currency;
  const norm = DRINKS[input.eventType];
  const station = norm.station;

  if (m.peakBarWait > BAR_WAIT_WARN) {
    const at = peaks.bar;
    const onSite = Math.round(Math.max(0, tl.arrivedBy(at) - tl.leftBy(at)));
    const recent = Math.round(Math.min(onSite, tl.arrivedBy(at) - tl.arrivedBy(at - 60)));
    const need = bartendersNeeded(input, tl);
    const during = tl.blockAt(at)?.title;
    const crowd =
      recent > 0 && onSite - recent > 0
        ? `${recent} of them in their first hour (${norm.firstHour} drinks an hour) and ${onSite - recent} after it (${norm.perHour} an hour)`
        : recent > 0
          ? `all in their first hour, ordering about ${norm.firstHour} drinks an hour each`
          : `each ordering about ${norm.perHour} drink${norm.perHour === 1 ? "" : "s"} an hour`;
    const staff = `${s.bartenders} ${station === "bar" ? "bartender" : "barista"}${s.bartenders === 1 ? " makes" : "s make"}`;
    out.push({
      id: "bar",
      kind: "bar",
      at: m.peakBarWaitAt,
      severity: m.peakBarWait > BAR_WAIT_BLOCK ? "blocker" : "warning",
      title: `The ${station} line hits ${m.peakBarWait} minutes at ${m.peakBarWaitAt}`,
      evidence: `At ${m.peakBarWaitAt}${during ? `, during ${during.toLowerCase()},` : ""} ${onSite} guests are on site, ${crowd}: about ${Math.round(barDemand(input, tl)(at) * 60)} orders an hour. ${staff} about ${s.bartenders * POURS_PER_MINUTE * 60} drinks an hour, so ${Math.round(bar.queue.get(at) ?? 0)} orders are waiting.`,
      fix: `Book ${need} ${station === "bar" ? "bartenders" : "baristas"} (about 1 per ${Math.round(input.guests / need) || GUESTS_PER_BARTENDER} guests here) so nobody waits more than ${BAR_WAIT_WARN} minutes.`,
    });
  }

  if (checkin && m.peakCheckinWait > CHECKIN_WAIT_WARN) {
    const at = peaks.checkin;
    const need = checkinNeeded(tl);
    out.push({
      id: "checkin",
      kind: "checkin",
      at: m.peakCheckinWaitAt,
      severity: m.peakCheckinWait > CHECKIN_WAIT_BLOCK ? "blocker" : "warning",
      title: `Check-in backs up to ${m.peakCheckinWait} minutes at ${m.peakCheckinWaitAt}`,
      evidence: `${input.guests} guests arrive mostly within ${tl.arrivals.window} minutes of doors. ${s.checkin} station${s.checkin === 1 ? "" : "s"} check in about ${s.checkin * CHECKIN_PER_MINUTE} a minute, so ${Math.round(checkin.queue.get(at) ?? 0)} people are in line.`,
      fix: `Open ${need} check-in stations so the line stays under ${CHECKIN_WAIT_WARN} minutes.`,
    });
  }

  if (m.mealNeeded > m.mealPlanned && m.mealPlanned > 0) {
    const mealRun = run.blocks.find((b) => b.id === mealId);
    const what =
      s.service === "plated"
        ? `Plated service for ${input.guests} guests with ${s.servers} server${s.servers === 1 ? "" : "s"}: each course takes ${meal.serve} minutes to reach every table, so ${PLATED_COURSES} courses and eating need ${meal.total} minutes`
        : `${input.guests} guests through ${s.buffetLines} ${s.service === "grab" ? "serving" : "buffet"} line${s.buffetLines === 1 ? "" : "s"} take ${meal.serve} minutes to get food, plus time to eat: ${meal.total} minutes`;
    const fixStaff: Staffing =
      s.service === "plated"
        ? { ...s, servers: Math.max(s.servers, Math.ceil(input.guests / GUESTS_PER_SERVER.plated)) }
        : { ...s, buffetLines: s.buffetLines + 1 };
    const better = mealMinutes(input.guests, fixStaff);
    out.push({
      id: "meal",
      kind: "meal",
      at: mealRun?.actualStart ?? "",
      severity: m.mealNeeded > m.mealPlanned + 5 ? "blocker" : "warning",
      title: `${mealRun?.title ?? "The meal"} needs ${m.mealNeeded} minutes but has ${m.mealPlanned}`,
      evidence: `${what}; the block is ${m.mealPlanned} minutes.`,
      fix:
        s.service === "plated"
          ? `Book ${fixStaff.servers} servers (1 per ${GUESTS_PER_SERVER.plated} guests): courses go out in ${better.serve} minutes and dinner takes ${better.total}.`
          : `Open a second serving line: food goes out in ${better.serve} minutes and the meal takes ${better.total}.`,
    });
  }

  if (m.overtimeMinutes > 0) {
    // Root causes only: blocks that add time themselves, not the ones pushed by them.
    const causes = run.blocks
      .filter((b) => b.rootCause)
      .slice(0, 4)
      .map((b) => `${b.title}: ${b.rootCause}`)
      .join("; ");
    const venue = budget?.lines.find((l) => l.category === "venue");
    out.push({
      id: "overtime",
      kind: "overtime",
      at: m.plannedFinish,
      severity: m.overtimeMinutes > 15 ? "blocker" : "warning",
      title: `The day runs ${m.overtimeMinutes} minutes past the venue's end`,
      evidence: `${causes}. With no buffer between blocks the delays stack, so the venue empties at ${m.actualFinish} instead of ${m.plannedFinish}.${venue && m.overtimeCost > 0 ? ` Overtime costs about ${money(m.overtimeCost, cur)}.` : ""}`,
      fix: "Put a buffer after every block that tends to run over and give the meal the time its staffing needs, taking the minutes from the end of the open-ended last block so the venue end stays the same.",
    });
  }

  const staffLine = budget?.lines.filter((l) => l.category === "staffing").reduce((a, l) => a + l.amount, 0) ?? 0;
  const contingency = budget?.lines.filter((l) => l.category === "contingency").reduce((a, l) => a + l.amount, 0) ?? 0;
  if (budget && m.staffCost > staffLine && s.bartenders + s.checkin > 1) {
    const gap = m.staffCost - staffLine;
    out.push({
      id: "staffCost",
      kind: "staffCost",
      at: run.slices[0]?.at ?? "",
      severity: "warning",
      title: "Day-of staff is not fully paid for",
      evidence: `${s.bartenders} ${station === "bar" ? "bartender" : "barista"}${s.bartenders === 1 ? "" : "s"}${s.checkin ? ` and ${s.checkin} check-in staff` : ""} cost about ${money(m.staffCost, cur)}; the staffing line is ${money(staffLine, cur)}.`,
      fix:
        gap <= contingency
          ? `Cover the ${money(gap, cur)} gap from contingency (${money(contingency, cur)}), or check whether the caterer's quote already includes bar staff.`
          : `Find ${money(gap, cur)} for staff: contingency (${money(contingency, cur)}) does not cover it.`,
    });
  }
  return out;
}

export function profileNoun(input: EventInput): string {
  return PROFILES[input.eventType].noun;
}

/** Staff counts the simulated day needs to stay under the wait limits, given how the day runs with `staffing`. */
export function staffingNeeds(input: EventInput, schedule: ScheduleDraft, staffing: Staffing): { bartenders: number; checkin: number } {
  const { tl } = simulateCore(input, schedule, undefined, { staffing });
  return { bartenders: bartendersNeeded(input, tl), checkin: needsCheckin(input) ? checkinNeeded(tl) : 0 };
}
