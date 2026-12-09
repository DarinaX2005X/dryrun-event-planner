import type {
  BudgetDraft,
  DayBlockRun,
  DayCheck,
  DayIncident,
  DayIncidentKind,
  DayLogistics,
  DayRun,
  DaySlice,
  EventInput,
  ScheduleDraft,
  Staffing,
} from "../domain";
import { money } from "../context";
import { toLocal } from "../profiles";
import { toMinutes } from "../tools/dates";
import {
  ARRIVAL,
  BAR_FACTOR,
  BAR_WAIT_BLOCK,
  BAR_WAIT_WARN,
  CHECKIN_PER_MINUTE,
  CHECKIN_WAIT_BLOCK,
  CHECKIN_WAIT_WARN,
  COAT_SHARE,
  COAT_WAIT_BLOCK,
  COAT_WAIT_WARN,
  COATS_PER_MINUTE,
  CREW_BREAK_HOURS,
  CREW_SHIFT_HOURS,
  DIETARY_SHARE,
  DRINKS,
  EARLIEST_CREW_CALL,
  EARLY_LEAVERS,
  GUESTS_PER_BARTENDER,
  GUESTS_PER_CAR,
  GUESTS_PER_SERVER,
  KIDS_PER_HOST,
  NORMS,
  OVERRUN_MIN,
  OVERRUN_PATTERN,
  OVERRUN_SHARE,
  OVERTIME_MULTIPLIER,
  PLATED_COURSES,
  POURS_PER_MINUTE,
  QUIET_HOURS_FROM,
  STAFF_RATE_USD,
} from "./norms";
import {
  crewHours,
  crewSize,
  expectedKids,
  mainMeal,
  mainSequence,
  mealMinutes,
  needsCheckin,
  needsCoatCheck,
  needsParking,
  paidBar,
  proposeLogistics,
  proposeStaffing,
  setupNeeded,
  toiletsNeeded,
} from "./plan";

/**
 * Run the day. A deterministic, minute-by-minute simulation of the event day
 * on the approved run of show with the staff and logistics the plan books.
 * Guests arrive on a realistic curve and queue wherever capacity is limited
 * (bar, check-in, coat check: fluid queues, arrivals in, service out), the
 * meal takes as long as the staffing allows, speeches overrun and delays stack
 * where the schedule has no buffer. Then every check that applies to this
 * event is run against the result: capacity, time, people, conditions and
 * money. Each check is parameterised by the brief and the plan and only runs
 * when it applies; a day that holds says so, with the numbers. Same plan in,
 * same day out.
 */

export const SLICE_MINUTES = 5;

/** HH:MM that wraps past midnight ("00:10") instead of clamping, so an overrun into the night shows its real time. */
export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Typical overrun of a block in minutes (speeches, ceremonies, awards). */
export function overrunOf(b: { title: string; kind: string; start: string; end: string }): number {
  if (b.kind !== "program" || !OVERRUN_PATTERN.test(b.title)) return 0;
  const len = toMinutes(b.end) - toMinutes(b.start);
  return Math.max(OVERRUN_MIN, Math.round(len * OVERRUN_SHARE));
}

interface Arrivals {
  doors: number;
  window: number;
  /** People arriving in each minute. */
  perMinute: Map<number, number>;
}

function arrivalsFor(input: EventInput, main: ScheduleDraft["blocks"]): Arrivals {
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

type Queue = { queue: Map<number, number>; wait: Map<number, number> };

/** Fluid queue: `demand(t)` arrivals into a server of `capacity` per minute. Returns queue and wait for each minute. */
function runQueue(from: number, to: number, demand: (t: number) => number, capacity: number): Queue {
  const queue = new Map<number, number>();
  const wait = new Map<number, number>();
  let q = 0;
  for (let t = from; t <= to; t++) {
    q = Math.max(0, q + demand(t) - capacity);
    queue.set(t, q);
    // With nobody serving, the wait is "until someone is found": reported as the queue length in minutes of arrivals, capped.
    wait.set(t, capacity > 0 ? q / capacity : Math.min(240, q));
  }
  return { queue, wait };
}

function peak(wait: Map<number, number>): { value: number; at: number } {
  let best = { value: 0, at: -1 };
  for (const [t, w] of wait) if (w > best.value + 1e-9) best = { value: w, at: t };
  return best;
}

/** Smallest count of servers (1..max) whose queue keeps the peak wait at or under `limit`. */
function smallestCapacity(from: number, to: number, demand: (t: number) => number, perServer: number, limit: number, max: number): number {
  const memo = new Map<number, number>();
  for (let t = from; t <= to; t++) memo.set(t, demand(t));
  const d = (t: number) => memo.get(t) ?? 0;
  for (let n = 1; n <= max; n++) if (peak(runQueue(from, to, d, n * perServer).wait).value <= limit) return n;
  return max;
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

/** Coats in at arrival, out at departure. */
function coatDemand(tl: Timeline) {
  return (t: number) => COAT_SHARE * ((tl.arrivals.perMinute.get(t) ?? 0) + Math.max(0, tl.leftBy(t) - tl.leftBy(t - 1)));
}

export function bartendersNeeded(input: EventInput, tl: Timeline): number {
  return smallestCapacity(tl.from, tl.to, barDemand(input, tl), POURS_PER_MINUTE, BAR_WAIT_WARN, 60);
}

export function checkinNeeded(tl: Timeline): number {
  return smallestCapacity(tl.from, tl.to, (t) => tl.arrivals.perMinute.get(t) ?? 0, CHECKIN_PER_MINUTE, CHECKIN_WAIT_WARN, 40);
}

export function coatCheckNeeded(tl: Timeline): number {
  return smallestCapacity(tl.from, tl.to, coatDemand(tl), COATS_PER_MINUTE, COAT_WAIT_WARN, 30);
}

export interface SimOptions {
  round?: number;
  staffing?: Staffing;
  logistics?: DayLogistics;
}

export function simulateDay(input: EventInput, schedule: ScheduleDraft, budget: BudgetDraft | undefined, opts: SimOptions = {}): DayRun {
  return simulateCore(input, schedule, budget, opts).run;
}

interface Core {
  run: DayRun;
  tl: Timeline;
}

function simulateCore(input: EventInput, schedule: ScheduleDraft, budget: BudgetDraft | undefined, opts: SimOptions): Core {
  const staffing = opts.staffing ?? schedule.staffing ?? proposeStaffing(input, schedule);
  const logistics = opts.logistics ?? schedule.logistics ?? proposeLogistics(input, schedule, staffing);
  const main = mainSequence(schedule.blocks);
  const arrivals = arrivalsFor(input, main);
  const checkinOn = needsCheckin(input);

  const allStart = Math.min(...schedule.blocks.map((b) => toMinutes(b.start)), arrivals.doors - ARRIVAL.earlyMinutes);
  const plannedEnd = Math.max(...main.map((b) => toMinutes(b.end)));
  const checkin = checkinOn ? runQueue(allStart, plannedEnd + 240, (t) => arrivals.perMinute.get(t) ?? 0, staffing.checkin * CHECKIN_PER_MINUTE) : undefined;

  // Blocks as they really run: overruns, the meal at the speed the staff allows, check-in spilling into the program.
  const meal = mealMinutes(input.guests, staffing);
  const mealBlock = mainMeal(main);
  const runs: DayBlockRun[] = [];
  const spans: { run: DayBlockRun; s: number; e: number }[] = [];
  let prevEnd = -Infinity;
  for (const b of main) {
    const ps = toMinutes(b.start);
    const pe = toMinutes(b.end);
    let start = Math.max(ps, prevEnd);
    const causes: string[] = [];
    if (start > ps) causes.push(`starts ${start - ps} min late because the block before ran over`);
    if (checkin && b.kind === "program" && ps <= arrivals.doors + arrivals.window + ARRIVAL.lateMinutes && ps >= arrivals.doors) {
      const stuck = checkin.queue.get(ps) ?? 0;
      if (stuck >= 1) {
        const delay = Math.min(30, Math.ceil(stuck / Math.max(CHECKIN_PER_MINUTE, staffing.checkin * CHECKIN_PER_MINUTE)));
        if (start < ps + delay) {
          start = ps + delay;
          causes.push(`${Math.round(stuck)} guests are still in the check-in line`);
        }
      }
    }
    let duration = pe - ps;
    if (b === mealBlock && meal.total > duration) {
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
  const arrivalMinutes = [...arrivals.perMinute.keys()];
  const firstArrival = Math.min(...arrivalMinutes);
  const lastArrival = Math.max(...arrivalMinutes);
  const cumulative: number[] = [];
  for (let m = firstArrival, s = 0; m <= lastArrival; m++) cumulative.push((s += arrivals.perMinute.get(m) ?? 0));
  const arrivedBy = (t: number) => (t < firstArrival ? 0 : t >= lastArrival ? cumulative[cumulative.length - 1] : cumulative[t - firstArrival]);
  const total = input.guests;
  const leftBy = (t: number) => {
    let s = 0;
    if (t >= leaveStart && leaveEnd > leaveStart) s += total * EARLY_LEAVERS * Math.min(1, (t - leaveStart) / (leaveEnd - leaveStart));
    if (t >= wrapStart) s += total * (1 - EARLY_LEAVERS) * Math.min(1, (t - wrapStart + 1) / 15);
    return Math.min(total, s);
  };
  const blockAt = (t: number) => spans.find((x) => x.s <= t && t < x.e)?.run;
  const tl: Timeline = { from, to, arrivals, arrivedBy, leftBy, blockAt };

  const bar = runQueue(from, to, barDemand(input, tl), staffing.bartenders * POURS_PER_MINUTE);
  const barPeak = peak(bar.wait);
  const checkinPeak = checkin ? peak(checkin.wait) : { value: 0, at: -1 };
  const coatsOn = needsCoatCheck(input);
  const coats = coatsOn ? runQueue(from, to, coatDemand(tl), logistics.coatCheck * COATS_PER_MINUTE) : undefined;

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

  // Money: venue overtime and day-of staff the plan books on top of the caterer.
  const cur = input.currency;
  const venue = budget?.lines.filter((l) => l.category === "venue").reduce((s, l) => s + l.amount, 0) ?? 0;
  const venueHours = Math.max(1, (plannedEnd - allStart) / 60);
  const overtimeMinutes = Math.max(0, actualFinish - plannedEnd);
  const overtimeCost = Math.round(((venue / venueHours) * OVERTIME_MULTIPLIER * overtimeMinutes) / 60);
  const barHours = Math.ceil(Math.max(1, (leaveEnd - arrivals.doors) / 60));
  const checkinHours = checkinOn ? Math.ceil((arrivals.window + ARRIVAL.lateMinutes + ARRIVAL.earlyMinutes) / 60) : 0;
  const coatHours = coatsOn ? Math.ceil(Math.max(1, (to - arrivals.doors) / 60)) : 0;
  const staffCost = Math.round(
    toLocal(STAFF_RATE_USD.bartender, cur) * (paidBar(input) ? staffing.bartenders : 0) * barHours +
      toLocal(STAFF_RATE_USD.checkin, cur) * (staffing.checkin * checkinHours + logistics.coatCheck * coatHours),
  );

  const run: DayRun = {
    round: opts.round ?? 1,
    staffing,
    logistics,
    checks: [],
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
    norms: [],
  };
  const ctx: CheckContext = {
    input,
    schedule,
    budget,
    run,
    tl,
    bar,
    checkin,
    coats,
    meal,
    mealId: mealBlock?.id,
    peaks: { bar: barPeak.at, checkin: checkinPeak.at },
  };
  const results = CHECKS.map((c) => c(ctx)).filter((r): r is CheckResult => r !== null);
  run.checks = results.map((r) => r.check);
  run.incidents = results.flatMap((r) => (r.incident ? [r.incident] : []));
  const used = new Set<string>(results.map((r) => r.check.id));
  run.norms = Object.entries(NORMS)
    .filter(([id]) => used.has(id))
    .flatMap(([, list]) => list)
    .filter((n, i, all) => all.findIndex((m) => m.label === n.label) === i);
  return { run, tl };
}

function staffingPhrase(s: Staffing): string {
  if (s.service === "plated") return `${s.servers} server${s.servers === 1 ? "" : "s"} for plated service`;
  return `${s.buffetLines} ${s.service === "grab" ? "serving" : "buffet"} line${s.buffetLines === 1 ? "" : "s"}`;
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

interface CheckContext {
  input: EventInput;
  schedule: ScheduleDraft;
  budget: BudgetDraft | undefined;
  run: DayRun;
  tl: Timeline;
  bar: Queue;
  checkin: Queue | undefined;
  coats: Queue | undefined;
  meal: { total: number; serve: number };
  mealId: string | undefined;
  peaks: { bar: number; checkin: number };
}

interface CheckResult {
  check: DayCheck;
  incident?: DayIncident;
}

type Check = (c: CheckContext) => CheckResult | null;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function normOf(id: DayIncidentKind): { norm: string; source: string } {
  const list = NORMS[id] ?? [];
  return { norm: list.map((n) => `${n.label}: ${n.value}`).join("; "), source: list.map((n) => n.source).join("; ") };
}

/** Builds the check row and, when it does not hold, the incident with the same words. */
function result(
  id: DayIncidentKind,
  label: string,
  status: DayCheck["status"],
  detail: string,
  incident?: { at: string; title: string; evidence: string; fix: string },
): CheckResult {
  const check: DayCheck = { id, label, status, detail: status === "ok" ? detail : (incident?.evidence ?? detail), ...normOf(id) };
  if (status === "ok" || !incident) return { check };
  return { check, incident: { id, kind: id, severity: status, ...incident } };
}

const barCheck: Check = ({ input, run, tl, bar, peaks }) => {
  const m = run.metrics;
  const s = run.staffing;
  const norm = DRINKS[input.eventType];
  const station = norm.station;
  const who = station === "bar" ? "bartender" : "barista";
  const label = station === "bar" ? "Bar line" : "Coffee line";
  if (m.peakBarWait <= BAR_WAIT_WARN) {
    return result(
      "bar",
      label,
      "ok",
      `${plural(s.bartenders, who)} keep${s.bartenders === 1 ? "s" : ""} the longest wait at ${m.peakBarWait} min${m.peakBarWait > 0 && m.peakBarWaitAt ? ` (${m.peakBarWaitAt})` : ""}, under the ${BAR_WAIT_WARN}-minute limit, with up to ${m.peakOnSite} guests on site.`,
    );
  }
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
  return result("bar", label, m.peakBarWait > BAR_WAIT_BLOCK ? "blocker" : "warning", "", {
    at: m.peakBarWaitAt,
    title: `The ${station} line hits ${m.peakBarWait} minutes at ${m.peakBarWaitAt}`,
    evidence: `At ${m.peakBarWaitAt}${during ? `, during ${during.toLowerCase()},` : ""} ${onSite} guests are on site, ${crowd}: about ${Math.round(barDemand(input, tl)(at) * 60)} orders an hour. ${plural(s.bartenders, who)} make${s.bartenders === 1 ? "s" : ""} about ${s.bartenders * POURS_PER_MINUTE * 60} drinks an hour, so ${Math.round(bar.queue.get(at) ?? 0)} orders are waiting.`,
    fix: `Book ${plural(need, who)} (about 1 per ${Math.round(input.guests / need) || GUESTS_PER_BARTENDER} guests here) so nobody waits more than ${BAR_WAIT_WARN} minutes at the arrival peak.`,
  });
};

const checkinCheck: Check = ({ input, run, tl, checkin, peaks }) => {
  if (!checkin) return null;
  const m = run.metrics;
  const s = run.staffing;
  if (s.checkin > 0 && m.peakCheckinWait <= CHECKIN_WAIT_WARN) {
    return result(
      "checkin",
      "Check-in",
      "ok",
      `${plural(s.checkin, "station")} check in about ${s.checkin * CHECKIN_PER_MINUTE} guests a minute; the longest wait is ${m.peakCheckinWait} min as ${input.guests} guests arrive over about ${tl.arrivals.window} minutes.`,
    );
  }
  const at = peaks.checkin;
  const need = checkinNeeded(tl);
  return result("checkin", "Check-in", m.peakCheckinWait > CHECKIN_WAIT_BLOCK || s.checkin === 0 ? "blocker" : "warning", "", {
    at: m.peakCheckinWaitAt,
    title: s.checkin === 0 ? `Nobody checks ${input.guests} guests in` : `Check-in backs up to ${m.peakCheckinWait} minutes at ${m.peakCheckinWaitAt}`,
    evidence: `${input.guests} guests arrive mostly within ${tl.arrivals.window} minutes of doors. ${plural(s.checkin, "station")} check in about ${s.checkin * CHECKIN_PER_MINUTE} a minute, so ${Math.round(checkin.queue.get(at) ?? 0)} people are in line.`,
    fix: `Open ${plural(need, "check-in station")} so the line stays under ${CHECKIN_WAIT_WARN} minutes.`,
  });
};

const mealCheck: Check = ({ input, run, meal, mealId }) => {
  const m = run.metrics;
  const s = run.staffing;
  if (m.mealPlanned <= 0) return null;
  const mealRun = run.blocks.find((b) => b.id === mealId);
  const title = mealRun?.title ?? "The meal";
  const what =
    s.service === "plated"
      ? `Plated service for ${input.guests} guests with ${plural(s.servers, "server")}: each course reaches every table in ${meal.serve} minutes, so ${PLATED_COURSES} courses and eating need ${meal.total} minutes`
      : `${input.guests} guests through ${plural(s.buffetLines, s.service === "grab" ? "serving line" : "buffet line")} take ${meal.serve} minutes to get food, plus time to eat: ${meal.total} minutes`;
  if (m.mealNeeded <= m.mealPlanned) return result("meal", "Meal service", "ok", `${what}; the block gives ${m.mealPlanned}.`);
  const fixStaff: Staffing =
    s.service === "plated"
      ? { ...s, servers: Math.max(s.servers + 1, Math.ceil(input.guests / GUESTS_PER_SERVER.plated)) }
      : { ...s, buffetLines: s.buffetLines + 1 };
  const better = mealMinutes(input.guests, fixStaff);
  return result("meal", "Meal service", m.mealNeeded > m.mealPlanned + 5 ? "blocker" : "warning", "", {
    at: mealRun?.actualStart ?? "",
    title: `${title} needs ${m.mealNeeded} minutes but has ${m.mealPlanned}`,
    evidence: `${what}; the block is ${m.mealPlanned} minutes.`,
    fix:
      s.service === "plated"
        ? `Book ${fixStaff.servers} servers: courses go out in ${better.serve} minutes and the meal takes ${better.total}.`
        : `Open another serving line: food goes out in ${better.serve} minutes and the meal takes ${better.total}.`,
  });
};

const overtimeCheck: Check = ({ input, run, budget }) => {
  const m = run.metrics;
  const over = run.blocks.filter((b) => overrunOf({ title: b.title, kind: b.kind, start: b.plannedStart, end: b.plannedEnd }) > 0);
  if (m.overtimeMinutes <= 0) {
    return result(
      "overtime",
      "Venue end",
      "ok",
      `The venue empties at ${m.actualFinish}, on time for the ${m.plannedFinish} end${over.length ? `; ${over.map((b) => b.title.toLowerCase()).join(", ")} can run over without pushing it` : ""}.`,
    );
  }
  const causes = run.blocks
    .filter((b) => b.rootCause)
    .slice(0, 4)
    .map((b) => `${b.title}: ${b.rootCause}`)
    .join("; ");
  const hasVenue = Boolean(budget?.lines.some((l) => l.category === "venue"));
  return result("overtime", "Venue end", m.overtimeMinutes > 15 ? "blocker" : "warning", "", {
    at: m.plannedFinish,
    title: `The day runs ${m.overtimeMinutes} minutes past the venue's end`,
    evidence: `${causes}. With no buffer between blocks the delays stack, so the venue empties at ${m.actualFinish} instead of ${m.plannedFinish}.${hasVenue && m.overtimeCost > 0 ? ` Overtime costs about ${money(m.overtimeCost, input.currency)}.` : ""}`,
    fix: "Put a buffer after every block that tends to run over and give the meal the time its staffing needs, taking the minutes from the end of the open-ended last block so the venue end stays the same.",
  });
};

const staffCostCheck: Check = ({ input, run, budget }) => {
  if (!budget) return null;
  const m = run.metrics;
  const s = run.staffing;
  const cur = input.currency;
  const station = DRINKS[input.eventType].station;
  const staffLine = budget.lines.filter((l) => l.category === "staffing").reduce((a, l) => a + l.amount, 0);
  const contingency = budget.lines.filter((l) => l.category === "contingency").reduce((a, l) => a + l.amount, 0);
  const who = [
    paidBar(input) ? plural(s.bartenders, station === "bar" ? "bartender" : "barista") : "",
    s.checkin ? `${s.checkin} check-in staff` : "",
    run.logistics.coatCheck ? `${run.logistics.coatCheck} coat-check staff` : "",
  ]
    .filter(Boolean)
    .join(", ");
  if (!who) return null;
  if (m.staffCost <= staffLine) {
    return result(
      "staffCost",
      "Day-of staff cost",
      "ok",
      `${who} cost about ${money(m.staffCost, cur)}; the staffing line (${money(staffLine, cur)}) covers it.`,
    );
  }
  const gap = m.staffCost - staffLine;
  // Contingency is there for costs like this; it becomes a risk once staff eats more than half of it (rule of thumb).
  if (gap <= contingency / 2) {
    return result(
      "staffCost",
      "Day-of staff cost",
      "ok",
      `${who} cost about ${money(m.staffCost, cur)}. ${staffLine > 0 ? `The staffing line covers ${money(staffLine, cur)} and the` : "There is no staffing line, so the"} ${money(gap, cur)} left comes out of contingency (${money(contingency, cur)}), less than half of it.`,
    );
  }
  const covered = gap <= contingency;
  return result("staffCost", "Day-of staff cost", covered || input.acceptLeanBudget ? "warning" : "blocker", "", {
    at: run.slices[0]?.at ?? "",
    title: covered ? "Day-of staff is paid from contingency" : "Day-of staff is not paid for",
    evidence: `${who} cost about ${money(m.staffCost, cur)}; the staffing line is ${money(staffLine, cur)}${covered ? `, so ${money(gap, cur)} comes out of contingency (${money(contingency, cur)})` : ` and contingency (${money(contingency, cur)}) cannot cover the ${money(gap, cur)} gap`}.`,
    fix: covered
      ? `Ask the caterer whether bar staff is in the quote; if not, set ${money(gap, cur)} aside from contingency.`
      : `Find ${money(gap, cur)} for staff: move it from optional lines, or ask the caterer for a package with bar staff included.`,
  });
};

const toiletsCheck: Check = ({ input, schedule, run }) => {
  if (!input.constraints.outdoor) return null;
  const need = toiletsNeeded(input, schedule);
  const have = run.logistics.toilets;
  if (have >= need.units) {
    return result("toilets", "Toilets", "ok", `${plural(have, "unit")} on site for ${input.guests} guests over the day; the norm asks for ${need.units}.`);
  }
  return result("toilets", "Toilets", have < need.units * 0.75 ? "blocker" : "warning", "", {
    at: run.slices[0]?.at ?? "",
    title: `${plural(have, "toilet unit")} for ${input.guests} guests on an open site`,
    evidence: `An open site has no building restrooms. ${input.guests} guests over this day need about ${need.units} units; the plan has ${have}, so lines form at every break.`,
    fix: `Rent ${need.units} units (${need.accessible} accessible) and put them where the crowd is, away from the food.`,
  });
};

const accessibilityCheck: Check = ({ input, schedule, run }) => {
  if (!input.constraints.accessibility) return null;
  if (!input.constraints.outdoor) {
    return result(
      "accessibility",
      "Accessibility",
      "ok",
      "Indoors: the venue's own step-free route and accessible restroom are used; the plan staffs the entrance and keeps seats near the front.",
    );
  }
  const need = Math.max(1, toiletsNeeded(input, schedule).accessible);
  const have = run.logistics.accessibleToilets;
  if (have >= need) return result("accessibility", "Accessibility", "ok", `${plural(have, "accessible unit")} on the open site; the norm asks for ${need}.`);
  return result("accessibility", "Accessibility", "blocker", "", {
    at: run.slices[0]?.at ?? "",
    title: "No accessible toilet on the open site",
    evidence: `The brief asks for accessibility and the site has no building, so every toilet is a rented unit. The plan has ${have} accessible units; at least ${need} are needed.`,
    fix: `Rent ${plural(need, "accessible unit")} on firm, level ground near the main area.`,
  });
};

const coatCheck: Check = ({ input, run, tl, coats }) => {
  if (!coats) return null;
  const p = peak(coats.wait);
  const wait = Math.round(p.value);
  const n = run.logistics.coatCheck;
  if (n > 0 && wait <= COAT_WAIT_WARN) {
    return result(
      "coatCheck",
      "Coat check",
      "ok",
      `${plural(n, "attendant")} take about ${Math.round(n * COATS_PER_MINUTE * 10) / 10} coats a minute; the longest wait is ${wait} min, at arrival or when everyone leaves.`,
    );
  }
  const need = coatCheckNeeded(tl);
  const leaving = p.at >= tl.to - 30 || (tl.leftBy(p.at) > 0 && tl.arrivals.perMinute.get(p.at) === undefined);
  return result("coatCheck", "Coat check", wait > COAT_WAIT_BLOCK || n === 0 ? "blocker" : "warning", "", {
    at: p.at >= 0 ? clock(p.at) : "",
    title: n === 0 ? `No coat check for ${input.guests} guests in a cold month` : `The coat line hits ${wait} minutes at ${clock(p.at)}`,
    evidence: `${input.date.slice(0, 7)} is a cold-season date (northern hemisphere assumed): about ${Math.round(COAT_SHARE * 100)}% of ${input.guests} guests check a coat. ${plural(n, "attendant")} handle about ${Math.round(n * COATS_PER_MINUTE * 10) / 10} coats a minute, so ${Math.round(coats.queue.get(p.at) ?? 0)} people wait ${leaving ? "to get their coats back at the end" : "as guests arrive"}.`,
    fix: `Staff ${plural(need, "coat-check attendant")}, so nobody waits more than ${COAT_WAIT_WARN} minutes.`,
  });
};

const parkingCheck: Check = ({ input, run }) => {
  if (!needsParking(input)) return null;
  const cars = Math.ceil(input.guests / GUESTS_PER_CAR);
  const have = run.logistics.parking;
  if (have >= cars) return result("parking", "Parking", "ok", `${have} parking spaces or shuttle seats arranged for about ${cars} cars.`);
  return result("parking", "Parking", "warning", "", {
    at: run.slices[0]?.at ?? "",
    title: `About ${cars} cars and ${have} places to put them`,
    evidence: `${input.guests} guests come in about ${cars} cars (2.5 guests a car). The plan arranges ${have} spaces or shuttle seats.`,
    fix: `Confirm ${cars} spaces with the venue, or book a shuttle from the nearest lot.`,
  });
};

const setupCheck: Check = ({ input, schedule, run }) => {
  const setup = mainSequence(schedule.blocks).find((b) => b.kind === "setup");
  const need = setupNeeded(input);
  const have = setup ? toMinutes(setup.end) - toMinutes(setup.start) : 0;
  const site = input.constraints.outdoor ? " on an open site (tent, toilets, power)" : "";
  const start = setup ? toMinutes(setup.start) : Infinity;
  if (have >= need && start < EARLIEST_CREW_CALL) {
    return result("setup", "Setup before doors", "warning", "", {
      at: setup?.start ?? "",
      title: `Setup would start at ${setup?.start}`,
      evidence: `${need} minutes of setup for ${input.guests} guests${site} before doors at ${setup?.end} means a crew call at ${setup?.start}. Few venues and vendors start before ${clock(EARLIEST_CREW_CALL)}.`,
      fix: "Book the site from the day before and do the heavy setup then (tent, toilets, power, stage), or open doors later.",
    });
  }
  if (have >= need) return result("setup", "Setup before doors", "ok", `${have} min of setup for ${input.guests} guests${site}; the norm asks for ${need}.`);
  return result("setup", "Setup before doors", need - have > 15 ? "blocker" : "warning", "", {
    at: setup?.start ?? run.slices[0]?.at ?? "",
    title: `Setup has ${have} minutes but needs about ${need}`,
    evidence: `Vendors need about ${need} minutes to set up for ${input.guests} guests${site} before doors at ${setup?.end ?? input.startTime}; the plan gives ${have}, so guests walk into a room that is still being built.`,
    fix: `Start setup ${need - have} minutes earlier and confirm the venue gives access from then.`,
  });
};

const curfewCheck: Check = ({ input, run }) => {
  if (!input.constraints.outdoor) return null;
  const loud = run.blocks.filter((b) => b.kind === "program" || b.kind === "guests");
  const last = loud[loud.length - 1];
  if (!last) return null;
  const real = toMinutes(last.plannedEnd) + last.slip;
  if (real <= QUIET_HOURS_FROM)
    return result("curfew", "Quiet hours", "ok", `The last program block ends at ${last.actualEnd}, before outdoor quiet hours at ${clock(QUIET_HOURS_FROM)}.`);
  return result("curfew", "Quiet hours", "warning", "", {
    at: clock(QUIET_HOURS_FROM),
    title: `Music outdoors runs past ${clock(QUIET_HOURS_FROM)}`,
    evidence: `${last.title} ends at ${last.actualEnd} on an open site. Many cities stop amplified sound outdoors at ${clock(QUIET_HOURS_FROM)}, and a noise complaint can end the party early.`,
    fix: `Check the local noise rule and the venue's permit; move the late part indoors or end amplified music by ${clock(QUIET_HOURS_FROM)}.`,
  });
};

const crewCheck: Check = ({ schedule, run }) => {
  const hours = crewHours(schedule);
  if (hours <= CREW_BREAK_HOURS) return null;
  const crew = crewSize(schedule, run.staffing, run.logistics);
  const h = Math.round(hours * 10) / 10;
  const actualHours = h + run.metrics.overtimeMinutes / 60;
  const l = run.logistics;
  const shiftsOk = actualHours <= CREW_SHIFT_HOURS || l.crewShifts > 1;
  if (l.crewMeals >= crew && shiftsOk) {
    return result(
      "crew",
      "Crew breaks and shifts",
      "ok",
      `The crew of about ${crew} works ${h} hours: ${l.crewMeals} crew meals and staggered breaks are planned${l.crewShifts > 1 ? ", and the crew works in two shifts" : `, within one ${CREW_SHIFT_HOURS}-hour shift`}.`,
    );
  }
  const missingMeals = l.crewMeals < crew;
  return result("crew", "Crew breaks and shifts", missingMeals ? "blocker" : "warning", "", {
    at: run.slices[0]?.at ?? "",
    title: missingMeals ? `${crew} crew work ${h} hours with no meal planned` : `The crew works ${Math.round(actualHours * 10) / 10} hours in one shift`,
    evidence: missingMeals
      ? `From setup to load-out is ${h} hours for about ${crew} staff and vendors. Past ${CREW_BREAK_HOURS} hours they need a break and a hot meal, and many vendor contracts require it; the plan feeds ${l.crewMeals}.`
      : `Setup to load-out takes ${Math.round(actualHours * 10) / 10} hours. Vendor contracts usually cover ${CREW_SHIFT_HOURS}–12 hours; past that overtime applies and tired crews make mistakes.`,
    fix: missingMeals
      ? `Add ${crew} crew meals to the caterer's count and stagger 30-minute breaks so the bar and buffet stay open.`
      : "Split the crew into an early setup shift and a service shift, or shorten the day.",
  });
};

const weatherCheck: Check = ({ input, schedule, budget, run }) => {
  if (!input.constraints.outdoor) return null;
  const call = schedule.blocks.find((b) => b.kind === "weather");
  const line = budget?.lines.filter((l) => l.category === "weather").reduce((a, l) => a + l.amount, 0) ?? 0;
  const planB = run.logistics.planB;
  if (planB !== "none" && call && (!budget || line > 0)) {
    return result(
      "weather",
      "Rain plan",
      "ok",
      `Plan B is ${planB === "tent" ? "a tent" : "an indoor space"} for ${input.guests} guests, decided at the ${call.start} weather call before vendors unload${budget ? `, paid from the ${money(line, input.currency)} weather line` : ""}.`,
    );
  }
  const missing = [
    planB === "none" ? "no tent or indoor space" : "",
    call ? "" : "no weather call before setup",
    budget && line <= 0 ? "no money set aside" : "",
  ].filter(Boolean);
  return result("weather", "Rain plan", "blocker", "", {
    at: call?.start ?? run.slices[0]?.at ?? "",
    title: "Rain would stop this outdoor day",
    evidence: `The event is outdoors for ${input.guests} guests, and the plan has ${missing.join(", ")}.`,
    fix: "Hold a tent or an indoor room for everyone, set the weather call two hours before setup and keep its cost in the budget.",
  });
};

const kidsCheck: Check = ({ input, schedule, run }) => {
  if (!input.constraints.kids) return null;
  const kids = expectedKids(input);
  const need = Math.max(1, Math.ceil(kids / KIDS_PER_HOST));
  const track = schedule.blocks.find((b) => b.kind === "kids");
  const have = run.logistics.kidsHosts;
  if (track && have >= need) {
    return result(
      "kids",
      "Kids' corner",
      "ok",
      `About ${kids} kids get a corner ${track.start}–${track.end} with ${plural(have, "host")} (1 per ${KIDS_PER_HOST}).`,
    );
  }
  return result("kids", "Kids' corner", "blocker", "", {
    at: track?.start ?? run.slices[0]?.at ?? "",
    title: track ? `${plural(have, "adult")} for about ${kids} kids` : "Kids have nowhere to be during the program",
    evidence: track
      ? `About ${kids} kids are expected (${Math.round((kids / input.guests) * 100)}% of guests); 1 adult per ${KIDS_PER_HOST} kids means ${need}.`
      : `About ${kids} kids are expected, and no kids' track runs alongside the adult program.`,
    fix: `Run a kids' corner during the longest adult block with ${plural(need, "host")}.`,
  });
};

const dietaryCheck: Check = ({ input, run }) => {
  if (!input.constraints.dietary) return null;
  const need = Math.ceil(input.guests * DIETARY_SHARE);
  const have = run.logistics.specialMeals;
  const s = run.staffing;
  const where =
    s.service === "plated"
      ? "served in the first wave of each course"
      : `a vegetarian and an allergen-free main on each of the ${plural(s.buffetLines, "line")}`;
  if (have >= need) return result("dietary", "Dietary plates", "ok", `${have} dietary plates ordered for about ${need} guests who need them, ${where}.`);
  return result("dietary", "Dietary plates", "blocker", "", {
    at: run.metrics.mealPlanned > 0 ? (run.blocks.find((b) => b.kind === "meal")?.actualStart ?? "") : "",
    title: `${have} dietary plates for about ${need} guests who need them`,
    evidence: `The brief mentions dietary needs; about ${Math.round(DIETARY_SHARE * 100)}% of ${input.guests} guests is ${need}. The caterer is told to make ${have}.`,
    fix: `Order ${need} dietary plates from the RSVP answers, ${where}.`,
  });
};

/** Every check the day knows. Each returns null when it does not apply to this event. */
const CHECKS: Check[] = [
  setupCheck,
  checkinCheck,
  coatCheck,
  barCheck,
  mealCheck,
  overtimeCheck,
  toiletsCheck,
  accessibilityCheck,
  parkingCheck,
  curfewCheck,
  crewCheck,
  weatherCheck,
  kidsCheck,
  dietaryCheck,
  staffCostCheck,
];

/** Staff counts the simulated day needs to stay under the wait limits, given how the day runs with `staffing`. */
export function staffingNeeds(
  input: EventInput,
  schedule: ScheduleDraft,
  staffing: Staffing,
  logistics?: DayLogistics,
): { bartenders: number; checkin: number; coatCheck: number } {
  const { tl } = simulateCore(input, schedule, undefined, { staffing, logistics });
  return {
    bartenders: bartendersNeeded(input, tl),
    checkin: needsCheckin(input) ? checkinNeeded(tl) : 0,
    coatCheck: needsCoatCheck(input) ? coatCheckNeeded(tl) : 0,
  };
}
