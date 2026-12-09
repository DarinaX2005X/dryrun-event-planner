import type { DayRun, EventInput, ScheduleBlock, ScheduleDraft, Staffing } from "../domain";
import { fromMinutes, toMinutes } from "../tools/dates";
import { GUESTS_PER_SERVER } from "./norms";
import { basicStaffing, mainMeal, mainSequence, mealMinutes, overrunOf, staffingNeeds } from "./simulate";

/**
 * Workhorse's day-run fixer. Takes the incidents the simulation found and
 * changes the plan with exact numbers: staff counts from the queue model,
 * the meal block from the service time, buffers after blocks that overrun.
 * Minutes added are taken from the end of the open-ended last block, so the
 * venue booking does not move unless there is no room left.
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
  const before = schedule.staffing ?? basicStaffing(input);
  const staffing: Staffing = { ...before };
  const reasons: string[] = [];

  if (kinds.has("bar") || kinds.has("checkin")) {
    const need = staffingNeeds(input, schedule, before);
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
  }

  const main = mainSequence(schedule.blocks);
  const meal = mainMeal(main);
  const extra = new Map<string, number>();
  if (meal && kinds.has("meal")) {
    const planned = toMinutes(meal.end) - toMinutes(meal.start);
    if (staffing.service === "plated") {
      const servers = Math.max(staffing.servers, Math.ceil(input.guests / GUESTS_PER_SERVER.plated));
      if (servers > staffing.servers) {
        changes.push(`Servers ${staffing.servers} → ${servers}`);
        reasons.push(
          `${servers} servers (1 per ${GUESTS_PER_SERVER.plated} guests) get each course out in ${mealMinutes(input.guests, { ...staffing, servers }).serve} minutes.`,
        );
        staffing.servers = servers;
      }
    } else {
      const startLines = staffing.buffetLines;
      while (mealMinutes(input.guests, staffing).total > planned && staffing.buffetLines < 8) staffing.buffetLines++;
      if (staffing.buffetLines > startLines) {
        changes.push(`Serving lines ${startLines} → ${staffing.buffetLines}`);
        reasons.push(`${staffing.buffetLines} serving lines get everyone fed within the meal block.`);
      }
    }
    const needed = mealMinutes(input.guests, staffing).total;
    if (needed > planned) {
      extra.set(meal.id, up5(needed - planned));
      changes.push(`${meal.title} ${planned} → ${planned + up5(needed - planned)} min`);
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

  staffing.why = {
    agent: "workhorse",
    reason: reasons.length ? `Changed after the day run: ${reasons.join(" ")}` : before.why.reason,
  };
  return { schedule: { kind: "schedule", blocks, staffing }, changes };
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
