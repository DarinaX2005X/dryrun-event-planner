import type { DayIncident, DayRun, ItemId, PlanResult } from "@/lib/domain";
import { diffPlans, type Change } from "@/lib/diff";
import { encodeBrief } from "@/lib/client/runState";
import { toIcs } from "@/lib/export";
import { PROFILES } from "@/lib/profiles";
import { daysBetween, formatDay } from "@/lib/tools/dates";

/** The event's name as the person wrote it, or the type of event. */
export function eventName(r: PlanResult): string {
  return r.input.title || PROFILES[r.input.eventType].label;
}

/** How many times Devil's Advocate looked at a part: 1 means the first draft went through. */
export function roundsFor(r: PlanResult, item: ItemId, change?: ChangeSet): number {
  const own = Math.max(1, r.verdicts.filter((v) => v.itemId === item).length);
  // A change re-opens a part: its new pages come on the next stock, on top of the earlier ones.
  if (change?.before && change.touched.has(item)) return roundsFor(change.before, item, change.beforeChange) + own;
  return own;
}

export function returnsWord(rounds: number): string {
  const n = rounds - 1;
  if (n <= 0) return "Approved as drafted";
  return `Approved after ${n === 1 ? "1 return" : `${n} returns`}`;
}

/** Days from the plan's today to a date, in words. */
export function leftWords(today: string, iso: string): string {
  const d = daysBetween(today, iso);
  if (d < 0) return d === -1 ? "was due yesterday" : `was due ${-d} days ago`;
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  return `in ${d} days`;
}

export function shortDay(iso: string): string {
  return formatDay(iso, false);
}

/** Share of the budget with one decimal, as the person reads it. */
export function sharePct(amount: number, total: number): string {
  if (!total) return "0%";
  return `${((amount / total) * 100).toFixed(1)}%`;
}

export interface ChangeSet {
  note?: string;
  changes: Change[];
  /** Budget category → the amount before the change, for lines that changed. */
  budgetWas: Map<string, number>;
  touched: Set<ItemId>;
  before: PlanResult;
  /** The change that produced `before`, when there were several in a row. */
  beforeChange?: ChangeSet;
}

export function changeSet(before: PlanResult | undefined, after: PlanResult, beforeChange?: ChangeSet): ChangeSet | undefined {
  if (!before) return undefined;
  const changes = diffPlans(before, after, after.input.currency);
  const budgetWas = new Map<string, number>();
  const old = new Map(before.budget.lines.map((l) => [l.category, l.amount]));
  for (const l of after.budget.lines) {
    const was = old.get(l.category);
    if (was !== undefined && was !== l.amount) budgetWas.set(l.category, was);
  }
  return { note: after.changeNote, changes, budgetWas, touched: new Set(changes.map((c) => c.item)), before, beforeChange };
}

/** Incidents of the first run that the final run no longer has: what the rehearsal fixed. */
export function fixedIncidents(first: DayRun, final: DayRun): DayIncident[] {
  const still = new Set(final.incidents.map((i) => `${i.kind}|${i.title}`));
  const stillKinds = new Set(final.incidents.filter((i) => i.severity === "blocker").map((i) => i.kind));
  return first.incidents.filter((i) => !still.has(`${i.kind}|${i.title}`) && !stillKinds.has(i.kind));
}

/** Minutes since midnight of a clock time. */
export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
/** Minutes from one clock time to a later one, across midnight if needed. */
export function span(from: string, to: string): number {
  const d = toMin(to) - toMin(from);
  return d < 0 ? d + 1440 : d;
}
export function clockAfter(origin: string, minutes: number): string {
  const t = (((toMin(origin) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

export interface DayTape {
  origin: string;
  parts: { key: string; label: string; value: number; hold?: boolean }[];
  limit: number;
  /** Minutes the day ends before the venue must be empty (negative when it runs over). */
  spare: number;
  was?: number;
  wasLabel?: string;
  marks: { at: number; label: string }[];
  verdict: string;
  finish: string;
  closes: string;
  /** Where the final run still breaks inside the day, first one. */
  breakAt?: string;
  /** The day fits the clock but its board is not settled (a decision or a check still open on it). */
  held: boolean;
}

/** Lower-cases the first letter so a title reads inside a sentence, keeping acronyms ("AV", "Q&A") as they are. */
function inSentence(title: string): string {
  return /^[A-Z][a-z]/.test(title) ? title[0].toLowerCase() + title.slice(1) : title;
}

/**
 * The day as the last run lived it, laid along the venue's hours: each block of the main sequence
 * runs to the start of the next one, so pauses stay inside the length and nothing parallel is counted twice.
 */
export function dayTape(r: PlanResult): DayTape | undefined {
  const { first, final } = r.dayRun;
  const seq = (run: DayRun) => {
    const main = run.blocks.filter((b) => b.kind !== "kids" && b.kind !== "weather");
    if (!main.length) return main;
    const o = main[0].actualStart;
    return [...main].sort((a, b) => span(o, a.actualStart) - span(o, b.actualStart));
  };
  const blocks = seq(final);
  if (!blocks.length) return undefined;
  const origin = blocks[0].actualStart;
  const m = final.metrics;
  // Only breaks that happen at a moment of the day are cut into the tape; overtime is the overflow itself,
  // and unpaid staff is a money problem, said on its own board.
  const blockers = final.incidents.filter((i) => i.severity === "blocker" && i.kind !== "overtime" && i.kind !== "staffCost");
  const parts = blocks.map((b, i) => ({
    key: b.id,
    label: b.title,
    value: Math.max(1, i < blocks.length - 1 ? span(b.actualStart, blocks[i + 1].actualStart) : span(b.actualStart, b.actualEnd)),
    hold: blockers.some((x) => b.actualStart <= x.at && x.at < b.actualEnd) || undefined,
  }));
  const limit = span(origin, m.plannedFinish);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const spare = limit - total;
  const firstBlocks = seq(first);
  const firstTotal = firstBlocks.length ? span(firstBlocks[0].actualStart, first.metrics.actualFinish) : total;
  const was = firstTotal !== total && first !== final ? firstTotal : undefined;
  const marks = blockers.map((i) => ({ at: span(origin, i.at), label: i.title }));
  // A day that fits the clock can still be held for something that is not a moment of it (staff nobody pays for):
  // the tape then must not read as settled.
  const openIssue = r.openIssues.find((i) => i.itemId === "schedule" && i.severity === "blocker");
  const asked = r.escalations.find((e) => e.itemId === "schedule");
  const held = !!openIssue || !!asked;
  const verdict =
    spare < 0
      ? `Ends at ${m.actualFinish}, ${-spare} min past closing`
      : blockers.length
        ? `Ends in time, but breaks at ${blockers[0].at}`
        : held
          ? `Ends at ${m.actualFinish} in time, but ${inSentence(openIssue?.title ?? asked?.question ?? "the day waits on your decision")}`
          : spare === 0
            ? `Ends at ${m.actualFinish}, the hour the venue must be empty`
            : `Ends at ${m.actualFinish}, ${spare} min before the venue must be empty`;
  return {
    origin,
    parts,
    limit,
    spare,
    was,
    wasLabel: was !== undefined ? `First run ended ${first.metrics.actualFinish}` : undefined,
    marks,
    verdict,
    finish: m.actualFinish,
    closes: m.plannedFinish,
    breakAt: blockers[0]?.at,
    held,
  };
}

/** The one line under the total: does the money add up, and does the day fit the venue. */
export function sheetSay(r: PlanResult, tape: DayTape | undefined): { kind: "go" | "hold"; text: string } {
  const sum = Math.round(r.budget.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const diff = Math.round((r.input.budget - sum) * 100) / 100;
  const cur = r.input.currency;
  const fmt = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n);
  const money =
    diff === 0
      ? "Every line adds up to your budget"
      : diff > 0
        ? `${fmt(diff)} of your budget is not assigned yet`
        : `The lines run ${fmt(-diff)} over your budget`;
  let day = "";
  let dayOk = true;
  const decisions = r.escalations.length;
  const blockers = r.openIssues.filter((i) => i.severity === "blocker").length;
  if (decisions) {
    day = decisions === 1 ? "one decision is yours before the plan holds" : `${decisions} decisions are yours before the plan holds`;
    dayOk = false;
  } else if (blockers) {
    day = blockers === 1 ? "one problem can still stop the day" : `${blockers} problems can still stop the day`;
    dayOk = false;
  } else if (tape) {
    if (tape.spare < 0) {
      day = `the day runs ${-tape.spare} minutes past the venue's ${tape.closes}`;
      dayOk = false;
    } else if (tape.breakAt) {
      day = `the day still breaks at ${tape.breakAt}`;
      dayOk = false;
    } else if (tape.spare === 0) day = `the day is done by ${tape.closes}, when the venue must be empty`;
    else day = `the day ends ${tape.spare} minutes before the venue must be empty`;
  }
  const ok = diff === 0 && dayOk;
  const join = (diff === 0) === dayOk ? ", and " : ", but ";
  return { kind: ok ? "go" : "hold", text: day ? `${money}${join}${day}.` : `${money}.` };
}

/** The block running at a clock time, by its planned times. */
export function blockAt(run: DayRun, at: string): string | undefined {
  const b = run.blocks.find((x) => x.plannedStart <= at && at < x.plannedEnd);
  return b?.id;
}

export function shareUrl(r: PlanResult, origin: string): string {
  return `${origin}/share#brief=${encodeBrief(r.input)}`;
}

export function icsFileName(r: PlanResult): string {
  const slug =
    eventName(r)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "event";
  return `${slug}-${r.input.date}.ics`;
}

/** Saves the plan as a calendar file: the event day and every checklist deadline. */
export function downloadIcs(r: PlanResult): void {
  const blob = new Blob([toIcs(r)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = icsFileName(r);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
