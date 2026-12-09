import type { DayLogistics, EventInput, ScheduleBlock, ScheduleDraft, Staffing } from "../domain";
import { toMinutes } from "../tools/dates";
import { plural } from "../text";
import {
  ACCESSIBLE_TOILET_SHARE,
  ARRIVAL,
  CHECKIN_PER_MINUTE,
  BUFFET_EAT_MINUTES,
  BUFFET_PER_LINE_MINUTE,
  CHECKIN_MIN_GUESTS,
  CHECKIN_TYPES,
  COAT_MIN_GUESTS,
  COAT_MONTHS,
  COAT_TYPES,
  SELF_SERVE_MAX_GUESTS,
  CREW_BREAK_HOURS,
  CREW_SHIFT_HOURS,
  DIETARY_SHARE,
  DRINKS,
  GRAB_EAT_MINUTES,
  GRAB_PER_LINE_MINUTE,
  GUESTS_PER_BARISTA,
  GUESTS_PER_BARTENDER,
  GUESTS_PER_BUFFET_LINE,
  GUESTS_PER_CAR,
  GUESTS_PER_CHECKIN,
  GUESTS_PER_COAT_ATTENDANT,
  GUESTS_PER_GRAB_LINE,
  GUESTS_PER_SERVER,
  GUESTS_PER_TOILET,
  KIDS_PER_HOST,
  KIDS_SHARE,
  PARKING_MIN_GUESTS,
  PLATED_COURSES,
  PLATED_EAT_MINUTES,
  PLATES_PER_SERVER_MINUTE,
  SERVICE,
  SETUP_BASE,
  SETUP_MAX,
  SETUP_OUTDOOR_EXTRA,
  SETUP_PER_GUEST,
  TOILET_ALCOHOL_FACTOR,
  TOILET_HOURS,
} from "./norms";

/**
 * Workhorse's day planner, rules executor. Sizes the day-of staff and
 * logistics from the plan itself (guest count, event type, the run of show,
 * the constraints) with ordinary industry ratios, the way an experienced
 * planner would before anyone simulates the day. It is a reasonable plan, not
 * a deliberately weak one: the day run then checks it against the dynamics
 * the ratios ignore (arrival surges, overruns, long shifts, money).
 */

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
export function mealMinutes(guests: number, s: Pick<Staffing, "service" | "servers" | "buffetLines">): { total: number; serve: number } {
  if (s.service === "plated") {
    const serve = Math.ceil(guests / (Math.max(1, s.servers) * PLATES_PER_SERVER_MINUTE));
    return { serve, total: PLATED_COURSES * (serve + PLATED_EAT_MINUTES) };
  }
  const rate = s.service === "grab" ? GRAB_PER_LINE_MINUTE : BUFFET_PER_LINE_MINUTE;
  const eat = s.service === "grab" ? GRAB_EAT_MINUTES : BUFFET_EAT_MINUTES;
  const serve = Math.ceil(guests / (Math.max(1, s.buffetLines) * rate));
  return { serve, total: serve + eat };
}

export function needsCheckin(input: EventInput): boolean {
  return CHECKIN_TYPES.has(input.eventType) && input.guests >= CHECKIN_MIN_GUESTS;
}

export function needsCoatCheck(input: EventInput): boolean {
  const month = Number(input.date.slice(5, 7));
  return COAT_TYPES.has(input.eventType) && !input.constraints.outdoor && input.guests >= COAT_MIN_GUESTS && COAT_MONTHS.has(month);
}

/** Below this crowd the host or a friend pours the drinks; from it up, bar staff is paid. */
export function paidBar(input: EventInput): boolean {
  return input.guests >= SELF_SERVE_MAX_GUESTS;
}

export function needsParking(input: EventInput): boolean {
  return input.guests >= PARKING_MIN_GUESTS;
}

/** Minutes of setup a crew needs before doors for this crowd and site. */
export function setupNeeded(input: Pick<EventInput, "guests" | "constraints">): number {
  const base = Math.min(SETUP_MAX, SETUP_BASE + input.guests * SETUP_PER_GUEST);
  return Math.ceil((base + (input.constraints.outdoor ? SETUP_OUTDOOR_EXTRA : 0)) / 5) * 5;
}

/** Event hours from doors to the end of the last guest block, used to size toilets. */
export function guestHours(schedule: ScheduleDraft): number {
  const main = mainSequence(schedule.blocks).filter((b) => b.kind !== "setup" && b.kind !== "wrap");
  if (!main.length) return 0;
  return (Math.max(...main.map((b) => toMinutes(b.end))) - Math.min(...main.map((b) => toMinutes(b.start)))) / 60;
}

/** Crew hours from the start of setup to the end of wrap-up. */
export function crewHours(schedule: ScheduleDraft): number {
  const main = mainSequence(schedule.blocks);
  if (!main.length) return 0;
  return (Math.max(...main.map((b) => toMinutes(b.end))) - Math.min(...main.map((b) => toMinutes(b.start)))) / 60;
}

export function toiletsNeeded(input: EventInput, schedule: ScheduleDraft): { units: number; accessible: number } {
  if (!input.constraints.outdoor) return { units: 0, accessible: 0 };
  const alcohol = DRINKS[input.eventType].station === "bar" ? TOILET_ALCOHOL_FACTOR : 1;
  const units = Math.max(1, Math.ceil((input.guests / GUESTS_PER_TOILET) * Math.max(1, guestHours(schedule) / TOILET_HOURS) * alcohol));
  const accessible = input.constraints.accessibility || units >= 2 ? Math.max(1, Math.ceil(units * ACCESSIBLE_TOILET_SHARE)) : 0;
  return { units, accessible };
}

export function expectedKids(input: EventInput): number {
  return input.constraints.kids ? Math.max(1, Math.round(input.guests * KIDS_SHARE)) : 0;
}

/** People working the day: staff from the staffing plan plus the vendors who own blocks (photographer, DJ, officiant…). */
export function crewSize(schedule: ScheduleDraft, staffing: Staffing, logistics: Pick<DayLogistics, "coatCheck" | "kidsHosts">): number {
  const hostRoles = /host|co-host|helper|lead|ushers?|mc|speakers?|facilitator|program|registration|caterer/i;
  const vendors = new Set(schedule.blocks.map((b) => b.owner).filter((o) => o && !hostRoles.test(o)));
  return staffing.bartenders + staffing.checkin + staffing.servers + logistics.coatCheck + logistics.kidsHosts + vendors.size;
}

/** Minutes over which most guests arrive: the first guest block, 15 to 60 minutes; 20 when doors open straight into program. */
export function arrivalWindow(input: EventInput, schedule?: ScheduleDraft): number {
  const first = schedule ? mainSequence(schedule.blocks).find((b) => b.kind !== "setup") : undefined;
  if (!first) return 30;
  const len = toMinutes(first.end) - toMinutes(first.start);
  return first.kind === "guests" || first.kind === "meal" ? Math.min(60, Math.max(15, len)) : 20;
}

/** Check-in stations for the arrival peak: the share arriving on time spread over the arrival window, 30 seconds each. */
function checkinForPeak(input: EventInput, schedule?: ScheduleDraft): number {
  const peakPerMinute = (input.guests * ARRIVAL.onTime) / arrivalWindow(input, schedule);
  return Math.max(1, Math.ceil(input.guests / GUESTS_PER_CHECKIN), Math.ceil(peakPerMinute / CHECKIN_PER_MINUTE));
}

/** Day-of staff sized by the usual ratios, then the meal staff raised until the meal fits its slot. */
export function proposeStaffing(input: EventInput, schedule?: ScheduleDraft): Staffing {
  const service = SERVICE[input.eventType];
  const station = DRINKS[input.eventType].station;
  const perBar = station === "bar" ? GUESTS_PER_BARTENDER : GUESTS_PER_BARISTA;
  const s: Staffing = {
    bartenders: Math.max(1, Math.ceil(input.guests / perBar)),
    checkin: needsCheckin(input) ? checkinForPeak(input, schedule) : 0,
    servers: Math.max(1, Math.ceil(input.guests / GUESTS_PER_SERVER[service])),
    buffetLines: service === "plated" ? 1 : Math.max(1, Math.ceil(input.guests / (service === "grab" ? GUESTS_PER_GRAB_LINE : GUESTS_PER_BUFFET_LINE))),
    service,
    why: { agent: "workhorse", reason: "" },
  };
  const meal = schedule ? mainMeal(mainSequence(schedule.blocks)) : undefined;
  const slot = meal ? toMinutes(meal.end) - toMinutes(meal.start) : Infinity;
  let bumped = false;
  if (service === "plated") {
    while (mealMinutes(input.guests, s).total > slot && s.servers < Math.ceil(input.guests / 4)) {
      s.servers++;
      bumped = true;
    }
  } else {
    while (mealMinutes(input.guests, s).total > slot && s.buffetLines < 8) {
      s.buffetLines++;
      bumped = true;
    }
  }
  const drinks = !paidBar(input)
    ? "the host or a friend pours the drinks"
    : station === "bar"
      ? `${s.bartenders} bartender${s.bartenders === 1 ? "" : "s"} (1 per ${perBar} guests)`
      : `${s.bartenders} barista${s.bartenders === 1 ? "" : "s"} (1 per ${perBar})`;
  const food =
    service === "plated"
      ? `${s.servers} servers for plated service (1 per ${GUESTS_PER_SERVER.plated}${bumped ? ", more so the courses fit the dinner slot" : ""})`
      : `${s.buffetLines} ${service === "grab" ? "serving" : "buffet"} line${s.buffetLines === 1 ? "" : "s"}${bumped ? " (enough to feed everyone inside the meal slot)" : ""} and ${s.servers} server${s.servers === 1 ? "" : "s"}`;
  const desk = s.checkin ? `, ${s.checkin} check-in station${s.checkin === 1 ? "" : "s"} for the arrival peak` : "";
  s.why = { agent: "workhorse", reason: `Sized from usual ratios for ${input.guests} guests: ${drinks}, ${food}${desk}.` };
  return s;
}

/** Logistics a planner arranges for this event: only what applies (toilets outdoors, coats in winter, parking for a big crowd…). */
export function proposeLogistics(input: EventInput, schedule: ScheduleDraft, staffing: Staffing): DayLogistics {
  const toilets = toiletsNeeded(input, schedule);
  const kidsHosts = input.constraints.kids ? Math.max(1, Math.ceil(expectedKids(input) / KIDS_PER_HOST)) : 0;
  const coatCheck = needsCoatCheck(input) ? Math.max(1, Math.ceil(input.guests / GUESTS_PER_COAT_ATTENDANT)) : 0;
  const hours = crewHours(schedule);
  const crewShifts = hours > CREW_SHIFT_HOURS ? 2 : 1;
  const crew = crewSize(schedule, staffing, { coatCheck, kidsHosts });
  const parts: string[] = [];
  if (toilets.units) parts.push(`${toilets.units} toilet units (${toilets.accessible} accessible) for an open site`);
  if (coatCheck) parts.push(`${plural(coatCheck, "coat-check attendant")} for a cold month`);
  if (needsParking(input)) parts.push(`${Math.ceil(input.guests / GUESTS_PER_CAR)} parking spaces or shuttle seats`);
  if (input.constraints.outdoor) parts.push("a tent as the rain plan");
  if (hours > CREW_BREAK_HOURS) parts.push(`${crew} crew meals for a ${Math.round(hours * 10) / 10}-hour day`);
  if (crewShifts > 1) parts.push("the crew split into two shifts");
  if (input.constraints.dietary) parts.push(`${Math.ceil(input.guests * DIETARY_SHARE)} dietary plates`);
  if (kidsHosts) parts.push(`${kidsHosts} kids' host${kidsHosts === 1 ? "" : "s"}`);
  return {
    toilets: toilets.units,
    accessibleToilets: toilets.accessible,
    coatCheck,
    parking: needsParking(input) ? Math.ceil(input.guests / GUESTS_PER_CAR) : 0,
    planB: input.constraints.outdoor ? "tent" : "none",
    crewMeals: hours > CREW_BREAK_HOURS ? crew : 0,
    crewShifts,
    specialMeals: input.constraints.dietary ? Math.ceil(input.guests * DIETARY_SHARE) : 0,
    kidsHosts,
    why: {
      agent: "workhorse",
      reason: parts.length ? `Arranged from the plan: ${parts.join(", ")}.` : "Nothing extra to arrange: an indoor venue's own facilities cover this crowd.",
    },
  };
}

/** Empty logistics, for a run that checks a plan with nothing arranged. */
export function noLogistics(): DayLogistics {
  return {
    toilets: 0,
    accessibleToilets: 0,
    coatCheck: 0,
    parking: 0,
    planB: "none",
    crewMeals: 0,
    crewShifts: 1,
    specialMeals: 0,
    kidsHosts: 0,
    why: { agent: "workhorse", reason: "Nothing arranged yet." },
  };
}

/** Workhorse's full day plan for a schedule: keeps staff and logistics already booked, proposes what is missing. */
export function planDay(input: EventInput, schedule: ScheduleDraft): ScheduleDraft {
  const staffing = schedule.staffing ?? proposeStaffing(input, schedule);
  const logistics = schedule.logistics ?? proposeLogistics(input, schedule, staffing);
  return { ...schedule, staffing, logistics };
}

export { SERVICE };
