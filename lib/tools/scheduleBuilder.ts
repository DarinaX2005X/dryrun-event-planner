import type { ScheduleBlock, Why } from "../domain";
import { fromMinutes, roundTo5, toMinutes } from "./dates";

export interface BlockSpec {
  title: string;
  minutes: number;
  owner: string;
  kind: ScheduleBlock["kind"];
  note?: string;
  why: Why;
}

export interface BuiltSchedule {
  blocks: ScheduleBlock[];
  /** True when program blocks had to be shortened to finish before midnight. */
  compressed: boolean;
  /** Blocks that did not fit before midnight even after shortening. */
  dropped: string[];
}

const DAY_END = 23 * 60 + 55;

/**
 * Schedule builder tool. Lays blocks end to end from the start time, adds the
 * setup before doors open and the wrap-up after, and shortens program blocks
 * proportionally (to at most half) when the day would run past midnight.
 */
export function buildSchedule(
  specs: BlockSpec[],
  startTime: string,
  setup: { minutes: number; owner: string; why: Why },
  wrap: { minutes: number; owner: string; why: Why },
): BuiltSchedule {
  const start = toMinutes(startTime);
  const setupStart = Math.max(0, start - setup.minutes);
  const available = DAY_END - wrap.minutes - start;
  const needed = specs.reduce((s, b) => s + b.minutes, 0);
  const factor = needed > available ? Math.max(0.5, available / needed) : 1;

  const blocks: ScheduleBlock[] = [];
  blocks.push({
    id: "setup",
    start: fromMinutes(setupStart),
    end: fromMinutes(start),
    title: "Setup and vendor arrival",
    owner: setup.owner,
    note: "Vendors load in, sound check, signage up.",
    kind: "setup",
    why: setup.why,
  });

  let cursor = start;
  const dropped: string[] = [];
  specs.forEach((spec, i) => {
    const minutes = Math.max(10, roundTo5(spec.minutes * factor));
    const limit = DAY_END - wrap.minutes;
    if (cursor + 10 > limit) {
      dropped.push(spec.title);
      return;
    }
    const end = Math.min(cursor + minutes, limit);
    blocks.push({
      id: `b${i + 1}`,
      start: fromMinutes(cursor),
      end: fromMinutes(end),
      title: spec.title,
      owner: spec.owner,
      note: spec.note ?? "",
      kind: spec.kind,
      why: spec.why,
    });
    cursor = end;
  });

  blocks.push({
    id: "wrap",
    start: fromMinutes(cursor),
    end: fromMinutes(Math.min(cursor + wrap.minutes, DAY_END)),
    title: "Wrap-up and load out",
    owner: wrap.owner,
    note: "Settle with vendors, lost and found, venue handover.",
    kind: "wrap",
    why: wrap.why,
  });

  return { blocks, compressed: factor < 1, dropped };
}
