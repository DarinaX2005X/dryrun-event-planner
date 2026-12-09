import "server-only";
import { runToResult } from "@/lib/agents/orchestrator";
import { EventInputSchema, type BudgetDraft, type DayIncident, type Issue, type PlanResult, type TraceEvent } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { daysBetween, formatDay, todayIso } from "@/lib/tools/dates";

/**
 * The landing illustrates the mechanism with a real run of the offline engine, never with typed-in numbers.
 * It runs the one-click samples and shows the first one whose day really breaks and is then fixed, so the
 * scene on the page is exactly what "Try a sample" opens. Everything shown is read from that run.
 */
export interface Rehearsal {
  today: string;
  sampleId: string;
  /** e.g. "Tech conference, 300 people". */
  label: string;
  currency: string;
  budget: number;
  guests: number;
  result: PlanResult;
  logs: Extract<TraceEvent, { t: "log" }>[];
  firstBudget: BudgetDraft | undefined;
  budgetReturn: Issue[];
  /** Where the first run of the day stops. */
  hold?: DayIncident;
  fixerChanges: string[];
}

export const sampleHref = (id: string) => `/plan?sample=${encodeURIComponent(id)}`;

const cache = new Map<string, Promise<Rehearsal>>();

export function getRehearsal(now: Date = new Date()): Promise<Rehearsal> {
  const today = todayIso(now);
  let hit = cache.get(today);
  if (!hit) {
    cache.clear();
    hit = build(today);
    cache.set(today, hit);
  }
  return hit;
}

async function build(today: string): Promise<Rehearsal> {
  const runs = [];
  for (const s of SAMPLES) {
    const input = EventInputSchema.parse(s.build(today));
    const { result, trace } = await runToResult(input, { today });
    const v = result.dayRun.verdicts;
    const brokeThenHeld = v.length > 1 && v[0].outcome === "sent_back" && v[v.length - 1].outcome === "approved";
    runs.push({ s, input, result, trace, brokeThenHeld });
    if (brokeThenHeld) break;
  }
  const pick = runs.find((x) => x.brokeThenHeld) ?? runs[0];
  const { s, input, result, trace } = pick;
  const logs = trace.filter((e): e is Extract<TraceEvent, { t: "log" }> => e.t === "log");
  const first = result.dayRun.first;
  const fixer = logs.find((l) => l.tool === "Day-run fixer");
  const blockers = first.incidents.filter((i) => i.severity === "blocker");
  return {
    today,
    sampleId: s.id,
    label: s.label,
    currency: input.currency,
    budget: input.budget,
    guests: input.guests,
    result,
    logs,
    firstBudget: result.firstDrafts.budget,
    budgetReturn: result.verdicts.find((v) => v.itemId === "budget" && v.outcome === "sent_back")?.issues ?? [],
    // Where the first run stops: the first problem that blocks the day, a line or a meal before an overrun at the end.
    hold: blockers.find((i) => i.kind !== "overtime") ?? blockers[0] ?? first.incidents[0],
    fixerChanges: fixer
      ? fixer.text
          .replace(/^Fixed the day:\s*/, "")
          .replace(/\.$/, "")
          .split(/;\s*/)
      : [],
  };
}

/** The block of the run that was on stage at a given time. */
export function blockAt<T extends { actualStart: string; actualEnd: string }>(blocks: T[], at: string): T | undefined {
  return blocks.find((b) => b.actualStart <= at && at < b.actualEnd) ?? blocks.find((b) => b.actualStart <= at && at <= b.actualEnd);
}

/** "in 1 day", "in 12 days", "today". */
export function fromToday(today: string, iso: string): string {
  const n = daysBetween(today, iso);
  if (n <= 0) return "today";
  return n === 1 ? "tomorrow" : `in ${n} days`;
}

export { formatDay };

/** Whole currency amounts for prose ("about $394"). Tables use the kit's money() with cents. */
export function roundMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

/** The last sentence of an evidence line: the one with the cause in numbers. */
export function lastSentence(text: string): string {
  const parts = text.split(/(?<=\.)\s+/);
  return parts[parts.length - 1];
}

/** The first amount written in a rules message, e.g. "Keep at least 5% (USD 1,500)" gives 1500. */
export function amountIn(text: string): number | undefined {
  const m = text.match(/[A-Z]{3}\s([\d,]+(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, "")) : undefined;
}
