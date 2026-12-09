import type { DayLogistics, DayRun, EventInput, ScheduleBlock, ScheduleDraft, Staffing } from "../domain";
import { fromMinutes, toMinutes } from "../tools/dates";
import { CREW_SHIFT_HOURS, DIETARY_SHARE, GUESTS_PER_CAR, GUESTS_PER_SERVER, KIDS_PER_HOST } from "./norms";
import { crewHours, crewSize, expectedKids, mainMeal, mainSequence, mealMinutes, planDay, setupNeeded, toiletsNeeded } from "./plan";
import { staffingNeeds, overrunOf } from "./simulate";

/**
 * Workhorse's day-run fixer. Takes the incidents the simulation found and
 * changes the plan with exact numbers: staff counts from the queue model, the
 * meal block from the service time, buffers after blocks that overrun, setup
 * from the setup norm, logistics from the norm each check used. Minutes added
 * to the program are taken from the end of the open-ended last block, so the
 * venue booking does not move unless there is no room left. Incidents it
 * cannot fix (money, quiet hours) are left for the user.
 */

export interface DayFix {
  schedule: ScheduleDraft;
  /** Human-readable list of what changed, for the log and the red-pen diff. */
  changes: string[];
}

const up5 = (m: number) => Math.ceil(m / 5) * 5;
/** The last block may shrink, but never below this. */
const MIN_LAST_BLOCK = 45;

export function fixDay(input: EventInput, schedule: ScheduleDraft, run: DayRun): DayFix {
  const changes: string[] = [];
  const kinds = new Set(run.incidents.map((i) => i.kind));
  const planned = planDay(input, schedule);
  const before = planned.staffing as Staffing;
  const staffing: Staffing = { ...before };
  const logistics: DayLogistics = { ...(planned.logistics as DayLogistics) };
  const reasons: string[] = [];
  const logisticReasons: string[] = [];

  if (kinds.has("bar") || kinds.has("checkin") || kinds.has("coatCheck")) {
    const need = staffingNeeds(input, schedule, before, logistics);
    if (kinds.has("bar") && need.bartenders > staffing.bartenders) {
      changes.push(`Bartenders ${staffing.bartenders} → ${need.bartenders}`);
      reasons.push(`${need.bartenders} bartenders keep the bar line under 10 minutes at the arrival peak (queue model).`);
      staffing.bartenders = need.bartenders;
    }
    if (kinds.has("checkin") && need.checkin > staffing.checkin) {
      changes.push(`Check-in stations ${staffing.checkin} → ${need.checkin}`);
      reasons.push(`${need.checkin} check-in stations keep the door line under 5 minutes.`);
      staffing.checkin = need.checkin;
    }
    if (kinds.has("coatCheck") && need.coatCheck > logistics.coatCheck) {
      changes.push(`Coat-check attendants ${logistics.coatCheck} → ${need.coatCheck}`);
      logisticReasons.push(`${need.coatCheck} coat-check attendants keep the coat line under 5 minutes at arrival and at the end.`);
      logistics.coatCheck = need.coatCheck;
    }
  }

  const main = mainSequence(schedule.blocks);
  const meal = mainMeal(main);
  const extra = new Map<string, number>();
  if (meal && kinds.has("meal")) {
    const slot = toMinutes(meal.end) - toMinutes(meal.start);
    if (staffing.service === "plated") {
      const start = staffing.servers;
      staffing.servers = Math.max(staffing.servers, Math.ceil(input.guests / GUESTS_PER_SERVER.plated));
      while (mealMinutes(input.guests, staffing).total > slot && staffing.servers < Math.ceil(input.guests / 4)) staffing.servers++;
      if (staffing.servers > start) {
        changes.push(`Servers ${start} → ${staffing.servers}`);
        reasons.push(`${staffing.servers} servers get each course out in ${mealMinutes(input.guests, staffing).serve} minutes.`);
      }
    } else {
      const start = staffing.buffetLines;
      while (mealMinutes(input.guests, staffing).total > slot && staffing.buffetLines < 8) staffing.buffetLines++;
      if (staffing.buffetLines > start) {
        changes.push(`Serving lines ${start} → ${staffing.buffetLines}`);
        reasons.push(`${staffing.buffetLines} serving lines get everyone fed within the meal block.`);
      }
    }
    const needed = mealMinutes(input.guests, staffing).total;
    if (needed > slot) {
      extra.set(meal.id, up5(needed - slot));
      changes.push(`${meal.title} ${slot} → ${slot + up5(needed - slot)} min`);
    }
  }

  // Buffers after blocks that overrun, unless the gap is already there.
  const buffers = new Map<string, number>();
  if (kinds.has("overtime") || kinds.has("meal")) {
    main.forEach((b, i) => {
      const over = overrunOf(b);
      if (over <= 0) return;
      const next = main[i + 1];
      const gap = next ? toMinutes(next.start) - toMinutes(b.end) : Infinity;
      if (gap < over) {
        buffers.set(b.id, up5(over - Math.max(0, gap)));
        changes.push(`${up5(over - Math.max(0, gap))}-min buffer after ${b.title}`);
      }
    });
  }

  let blocks = schedule.blocks;
  const added = [...extra.values(), ...buffers.values()].reduce((s, v) => s + v, 0);
  if (added > 0) blocks = relayout(schedule.blocks, extra, buffers, added, changes);

  // Setup starts earlier; doors and the venue end stay where they are.
  if (kinds.has("setup")) {
    const setup = blocks.find((b) => b.kind === "setup");
    if (setup) {
      const have = toMinutes(setup.end) - toMinutes(setup.start);
      const need = setupNeeded(input);
      const start = Math.max(0, toMinutes(setup.end) - need);
      if (start < toMinutes(setup.start)) {
        changes.push(`Setup ${have} → ${toMinutes(setup.end) - start} min (from ${fromMinutes(start)})`);
        blocks = blocks.map((b) =>
          b === setup
            ? {
                ...b,
                start: fromMinutes(start),
                why: { agent: "workhorse" as const, reason: `Lengthened after the day run: ${need} minutes of setup for ${input.guests} guests.` },
              }
            : b,
        );
      }
    }
  }

  const fixed: ScheduleDraft = { kind: "schedule", blocks, staffing };
  if (kinds.has("toilets") || kinds.has("accessibility")) {
    const need = toiletsNeeded(input, fixed);
    if (need.units > logistics.toilets) {
      changes.push(`Toilet units ${logistics.toilets} → ${need.units}`);
      logisticReasons.push(`${need.units} toilet units for ${input.guests} guests on an open site.`);
      logistics.toilets = need.units;
    }
    const acc = Math.max(1, need.accessible);
    if (acc > logistics.accessibleToilets) {
      changes.push(`Accessible units ${logistics.accessibleToilets} → ${acc}`);
      logistics.accessibleToilets = acc;
    }
  }
  if (kinds.has("parking")) {
    const cars = Math.ceil(input.guests / GUESTS_PER_CAR);
    changes.push(`Parking or shuttle seats ${logistics.parking} → ${cars}`);
    logistics.parking = cars;
  }
  if (kinds.has("weather") && logistics.planB === "none") {
    changes.push("Rain plan: a tent for every guest");
    logistics.planB = "tent";
  }
  if (kinds.has("kids")) {
    const need = Math.max(1, Math.ceil(expectedKids(input) / KIDS_PER_HOST));
    if (need > logistics.kidsHosts) {
      changes.push(`Kids' hosts ${logistics.kidsHosts} → ${need}`);
      logistics.kidsHosts = need;
    }
  }
  if (kinds.has("dietary")) {
    const need = Math.ceil(input.guests * DIETARY_SHARE);
    changes.push(`Dietary plates ${logistics.specialMeals} → ${need}`);
    logistics.specialMeals = need;
  }
  if (kinds.has("crew") || (kinds.has("overtime") && logistics.crewMeals > 0)) {
    const hours = crewHours(fixed);
    const crew = crewSize(fixed, staffing, logistics);
    if (crew > logistics.crewMeals) {
      changes.push(`Crew meals ${logistics.crewMeals} → ${crew}`);
      logisticReasons.push(`${crew} crew meals and staggered breaks for a ${Math.round(hours * 10) / 10}-hour day.`);
      logistics.crewMeals = crew;
    }
    if (hours + run.metrics.overtimeMinutes / 60 > CREW_SHIFT_HOURS && logistics.crewShifts < 2) {
      changes.push("Crew split into a setup shift and a service shift");
      logistics.crewShifts = 2;
    }
  }

  staffing.why = {
    agent: "workhorse",
    reason: reasons.length ? `Changed after the day run: ${reasons.join(" ")}` : before.why.reason,
  };
  if (logisticReasons.length) logistics.why = { agent: "workhorse", reason: `Changed after the day run: ${logisticReasons.join(" ")}` };
  return { schedule: { kind: "schedule", blocks, staffing, logistics }, changes };
}

/**
 * Run-of-show practice: a buffer after every block that tends to overrun (speeches, ceremonies, awards),
 * taken from the open-ended last block so the venue end stays put. Used by Workhorse when it lays out a schedule.
 */
export function withBuffers(blocks: ScheduleBlock[]): { blocks: ScheduleBlock[]; changes: string[] } {
  const main = mainSequence(blocks);
  const buffers = new Map<string, number>();
  const changes: string[] = [];
  main.forEach((b, i) => {
    const over = overrunOf(b);
    const next = main[i + 1];
    if (over <= 0 || !next) return;
    const gap = toMinutes(next.start) - toMinutes(b.end);
    if (gap < over) {
      buffers.set(b.id, up5(over - Math.max(0, gap)));
      changes.push(`${up5(over - Math.max(0, gap))}-min buffer after ${b.title}`);
    }
  });
  const added = [...buffers.values()].reduce((s, v) => s + v, 0);
  return { blocks: added > 0 ? relayout(blocks, new Map(), buffers, added, changes) : blocks, changes };
}

function relayout(blocks: ScheduleBlock[], extra: Map<string, number>, buffers: Map<string, number>, added: number, changes: string[]): ScheduleBlock[] {
  const main = mainSequence(blocks);
  const wrapIdx = main.findIndex((b) => b.kind === "wrap");
  const lastOpen = [...main].reverse().find((b) => b.kind === "program" || b.kind === "guests");
  const lastLen = lastOpen ? toMinutes(lastOpen.end) - toMinutes(lastOpen.start) : 0;
  const absorb = lastOpen && lastOpen.id !== main[wrapIdx]?.id ? Math.min(added, Math.max(0, lastLen - MIN_LAST_BLOCK)) : 0;

  const moved = new Map<string, { start: number; end: number }>();
  let shift = 0;
  for (const b of main) {
    const s = toMinutes(b.start) + shift;
    let len = toMinutes(b.end) - toMinutes(b.start) + (extra.get(b.id) ?? 0);
    if (b === lastOpen && absorb > 0) {
      len -= absorb;
      shift -= absorb;
      changes.push(`${b.title} ${lastLen} → ${len} min so the venue end does not move`);
    }
    moved.set(b.id, { start: s, end: s + len });
    shift += (extra.get(b.id) ?? 0) + (buffers.get(b.id) ?? 0);
  }
  if (shift > 0) changes.push(`The day ends ${shift} min later; extend the venue booking`);

  return blocks.map((b) => {
    if (b.kind === "kids") {
      // The kids' track runs alongside the block it was anchored to.
      const anchor = main.find((m) => m.start === b.start && m.end === b.end);
      const pos = anchor ? moved.get(anchor.id) : undefined;
      return pos ? { ...b, start: fromMinutes(pos.start), end: fromMinutes(pos.end) } : b;
    }
    const pos = moved.get(b.id);
    if (!pos) return b;
    const note = buffers.has(b.id) ? `${b.note} ${buffers.get(b.id)}-minute buffer after this for overrun.`.trim() : b.note;
    return {
      ...b,
      start: fromMinutes(pos.start),
      end: fromMinutes(pos.end),
      note,
      why: extra.has(b.id) ? { agent: "workhorse" as const, reason: `Lengthened after the day run: the meal needs this long with the booked staff.` } : b.why,
    };
  });
}
