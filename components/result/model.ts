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
