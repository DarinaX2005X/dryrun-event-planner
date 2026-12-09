import "server-only";
import { runToResult } from "@/lib/agents/orchestrator";
import { EventInputSchema, type DayIncident, type EventInput, type Issue, type PlanResult, type TraceEvent } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { daysBetween, formatDay, todayIso } from "@/lib/tools/dates";

/**
 * The landing shows the mechanism on real offline runs of the engine, never on typed-in numbers.
 * Every one-click sample is run, and each scene takes the sample whose real outcome shows its point:
 * the day scenes take the first sample whose day run finds a problem at a time of day, the scene
 * of the agents takes the first sample whose budget Devil's Advocate really sent back and then approved.
 * Nothing is tuned to look better: what the page draws is read from those runs.
 */
export type Log = Extract<TraceEvent, { t: "log" }>;

export interface SampleRun {
  sampleId: string;
  /** e.g. "Garden wedding, 150 guests". */
  label: string;
  input: EventInput;
  result: PlanResult;
  logs: Log[];
}

export interface Landing {
  today: string;
  /** The sample the day scenes and the ending are drawn from. */
  day: SampleRun;
  /** The problems its first day run found at a time of day, the worst first. */
  incidents: DayIncident[];
  /** The sample whose budget was sent back and approved after a revision, when one exists. */
  back?: SampleRun & { issues: Issue[] };
}

export const sampleHref = (id: string) => `/plan?sample=${encodeURIComponent(id)}`;

const cache = new Map<string, Promise<Landing>>();

export function getLanding(now: Date = new Date()): Promise<Landing> {
  const today = todayIso(now);
  let hit = cache.get(today);
  if (!hit) {
    cache.clear();
    hit = build(today);
    cache.set(today, hit);
  }
  return hit;
}

/** Problems located at a moment of the day. Money gaps (day-of staff not paid for) are not a time of day. */
const timed = (r: SampleRun) =>
  r.result.dayRun.first.incidents
    .filter((i) => i.kind !== "staffCost" && /^\d\d:\d\d$/.test(i.at))
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "blocker" ? -1 : 1));

async function build(today: string): Promise<Landing> {
  const runs: SampleRun[] = [];
  for (const s of SAMPLES) {
    const input = EventInputSchema.parse(s.build(today));
    const { result, trace } = await runToResult(input, { today });
    runs.push({ sampleId: s.id, label: s.label, input, result, logs: trace.filter((e): e is Log => e.t === "log") });
  }
  const day =
    runs.find((r) => timed(r).some((i) => i.severity === "blocker")) ?? runs.find((r) => timed(r).length > 0) ?? runs[0];
  const sentBack = (r: SampleRun) => {
    const v = r.result.verdicts.filter((x) => x.itemId === "budget");
    return v.length > 1 && v[0].outcome === "sent_back" && v[v.length - 1].outcome === "approved";
  };
  const back = runs.find(sentBack);
  return {
    today,
    day,
    incidents: timed(day),
    back: back
      ? { ...back, issues: back.result.verdicts.find((v) => v.itemId === "budget" && v.outcome === "sent_back")?.issues ?? [] }
      : undefined,
  };
}

/* ---- Reading the runs ---- */

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const clock = (min: number) => {
  const t = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
/** Minutes from one time of day to a later one, across midnight. */
export const span = (from: string, to: string) => {
  const d = toMin(to) - toMin(from);
  return d < 0 ? d + 1440 : d;
};

/** The block of the run that was going on at a given time. */
export function blockAt<T extends { actualStart: string; actualEnd: string }>(blocks: T[], at: string): T | undefined {
  return blocks.find((b) => b.actualStart <= at && at < b.actualEnd) ?? blocks.find((b) => b.actualStart <= at && at <= b.actualEnd);
}

/** "in 12 days", "tomorrow", "today". */
export function fromToday(today: string, iso: string): string {
  const n = daysBetween(today, iso);
  if (n <= 0) return "today";
  return n === 1 ? "tomorrow" : `in ${n} days`;
}

export { daysBetween, formatDay };

/** Whole currency amounts: "$24,000", "₹1,008". Rows inside a board use the kit's money() with cents. */
export function wholeMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

/** The last sentence of an evidence line: the one with the cause in numbers. */
export function lastSentence(text: string): string {
  const parts = text.split(/(?<=\.)\s+/);
  return parts[parts.length - 1];
}

/** Every amount written in a rules message, e.g. "INR 800 ... INR 1,008" gives [800, 1008]. */
export function amountsIn(text: string): number[] {
  return [...text.matchAll(/[A-Z]{3}\s([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

/** How much of its limit each part really uses, for the length of the tape on its board. */
export function fills(result: PlanResult, today: string) {
  const blocks = result.schedule.blocks;
  const m = result.dayRun.final.metrics;
  const tasks = [...result.checklist.tasks].sort((a, b) => a.due.localeCompare(b.due));
  const lastDue = tasks[tasks.length - 1]?.due;
  const runway = daysBetween(today, result.input.date);
  return {
    budget: result.budget.lines.reduce((s, l) => s + l.amount, 0) / result.input.budget,
    day: blocks.length ? span(blocks[0].start, m.actualFinish) / Math.max(1, span(blocks[0].start, m.plannedFinish)) : undefined,
    checklist: lastDue && runway > 0 ? daysBetween(today, lastDue) / runway : undefined,
    tasks,
  };
}

/** Which budget line a rules check is about. */
export const HELD_LINE: Record<string, string> = {
  "budget.cateringFloor": "catering",
  "budget.contingency": "contingency",
};
