import type { BudgetCategory, BudgetDraft, BudgetLine, Brief, ChecklistDraft, EventInput, Issue, ScheduleBlock, ScheduleDraft } from "../domain";
import { money } from "../context";
import { CATEGORY_CAP, CATEGORY_LABEL, DEFAULT_CAP, MIN_CONTINGENCY, OPTIONAL_CATEGORIES, PROFILES, TASK_TEMPLATES, scaledLead } from "../profiles";
import { inSentence } from "../text";
import { allocate, budgetStep } from "../tools/allocator";
import { FEE_SHARE } from "../checks";
import { buildSchedule, type BlockSpec } from "../tools/scheduleBuilder";
import { scheduleTasks, type TaskSpec } from "../tools/checklistBuilder";
import { daysBetween, fromMinutes, toMinutes } from "../tools/dates";
import { setupNeeded, withBuffers } from "../dayrun";
import { assignRoles } from "./mastermind";

/**
 * Workhorse, rules-engine executor. Every draft is a reasonable plan by the
 * usual norms and goes through the real tools: the budget is split by the
 * event type's typical shares with a contingency and room for service charges,
 * the run of show is laid end to end with buffers, and deadlines count back
 * from today. What the first budget does not do yet is check the split against
 * per-guest minimums; when the money per guest is thin, that is a real finding
 * for Devil's Advocate, and the revision protects food and venue first.
 */

export type DraftMode = "first" | "revise" | "tradeoff";

export function budgetWeights(input: EventInput, mode: DraftMode): Partial<Record<BudgetCategory, number>> {
  const w: Partial<Record<BudgetCategory, number>> = { ...PROFILES[input.eventType].shares };
  if (input.guests > 120) {
    w.staffing = Math.max(w.staffing ?? 0, 4);
    w.transport = Math.max(w.transport ?? 0, 3);
  }
  if (input.constraints.kids) w.kids = 3;
  if (input.constraints.accessibility) w.accessibility = 3;
  if (input.constraints.outdoor) w.weather = 6;
  if (mode === "tradeoff") for (const c of OPTIONAL_CATEGORIES) delete w[c];
  return w;
}

function line(category: BudgetCategory, amount: number, note: string, reason: string): BudgetLine {
  return { category, label: CATEGORY_LABEL[category], amount, note, why: { agent: "workhorse", reason } };
}

/**
 * Splits the budget into lines. `staffCost` is what the day-of staff booked by
 * an earlier day run costs; a revision then pays it from its own staffing line
 * instead of leaving it to contingency.
 */
export function draftBudget(input: EventInput, brief: Pick<Brief, "context">, mode: DraftMode, issues: Issue[] = [], staffCost = 0): BudgetDraft {
  const ctx = brief.context;
  const total = input.budget;
  const weights = budgetWeights(input, mode);
  const noun = PROFILES[input.eventType].noun;

  const minContingency = input.cancelledVendor ? 0.1 : MIN_CONTINGENCY;
  const floors: Partial<Record<BudgetCategory, number>> = { contingency: Math.ceil(total * minContingency) };
  const essentialsFit = ctx.essentialsFit;
  // The first split follows the typical shares; revisions also hold food and venue at their per-guest minimums.
  if (essentialsFit && mode !== "first") {
    floors.catering = Math.ceil(ctx.cateringBand.min * input.guests);
    if (weights.venue) floors.venue = Math.ceil(ctx.venueMinPerGuest * input.guests);
    // Staff is paid only when food, the venue and contingency still fit; otherwise the day run hands the gap to the person.
    const held = Object.values(floors).reduce((s, v) => s + (v ?? 0), 0);
    if (staffCost > 0 && held + Math.ceil(staffCost) <= total) floors.staffing = Math.ceil(staffCost);
  }
  const caps: Partial<Record<BudgetCategory, number>> = {};
  for (const c of Object.keys(weights) as BudgetCategory[]) caps[c] = CATEGORY_CAP[c] ?? DEFAULT_CAP;

  const step = budgetStep(total);
  let alloc = allocate({ total, weights, floors, caps, step });
  // Quotes for food and venue rarely include service charge and tax: reserve them in contingency when the money allows.
  const feesFor = (a: typeof alloc) => Math.ceil(((a.amounts.catering ?? 0) + (a.amounts.venue ?? 0)) * FEE_SHARE);
  let feesReserved = false;
  if (essentialsFit && (alloc.amounts.contingency ?? 0) < feesFor(alloc)) {
    const withFees = allocate({ total, weights, floors: { ...floors, contingency: Math.max(floors.contingency ?? 0, feesFor(alloc)) }, caps, step });
    if (withFees.feasible) {
      alloc = withFees;
      feesReserved = true;
    }
  }
  const feedback = new Set(issues.map((i) => i.checkId));
  const lines = (Object.keys(alloc.amounts) as BudgetCategory[])
    .filter((c) => (alloc.amounts[c] ?? 0) > 0)
    .map((c) => {
      const amount = alloc.amounts[c] ?? 0;
      const share = Math.round((amount / total) * 1000) / 10;
      let reason =
        mode === "first"
          ? `${share}% of the budget, the usual share for a ${noun}.`
          : `${share}% of the budget, set by the allocator from the ${noun} template.`;
      let note = "";
      if (c === "catering") {
        note = `${money(amount / input.guests, input.currency)} per guest`;
        if (feedback.has("budget.cateringFloor") || floors.catering)
          reason = `Raised to at least ${money(ctx.cateringBand.min, input.currency)} per guest so nobody goes hungry.`;
      }
      if (c === "venue") note = `${money(amount / input.guests, input.currency)} per guest`;
      if (c === "contingency")
        reason = `Kept at ${share}% for surprises${input.cancelledVendor ? " and rush fees after the cancellation" : ""}${feesReserved ? `, including about ${Math.round(FEE_SHARE * 100)}% service charge and tax on food and venue quotes` : ""}.`;
      if (c === "staffing" && floors.staffing) {
        note = `Day-of staff about ${money(floors.staffing, input.currency)}`;
        reason = `Holds at least ${money(floors.staffing, input.currency)} for the day-of staff the day run booked, so they are not paid out of contingency.`;
      }
      if (c === "kids") reason = "The brief says kids are coming.";
      if (c === "accessibility") reason = "The brief asks for accessibility support.";
      if (c === "weather") reason = "Outdoor events need a rain plan.";
      if (mode === "tradeoff" && c !== "contingency") reason += " Optional lines were dropped to protect food and venue.";
      return line(c, amount, note, reason);
    });
  return { kind: "budget", total, lines };
}

function programSpecs(input: EventInput): BlockSpec[] {
  const profile = PROFILES[input.eventType];
  return profile.program.map((b) => ({
    title: b.title,
    minutes: b.minutes,
    owner: b.owner,
    kind: b.kind,
    note:
      b.kind === "meal" && input.constraints.dietary
        ? "Dishes labelled for allergies and diets."
        : b.kind === "guests" && input.constraints.accessibility && b.title.toLowerCase().includes("arrive")
          ? "Step-free entrance staffed, reserved seating near the front."
          : "",
    why: { agent: "workhorse", reason: `Standard ${b.minutes}-minute slot for a ${profile.noun}.` },
  }));
}

/** Setup before doors from the setup norm (crowd size, open site). */
function setupMinutes(input: EventInput): number {
  return setupNeeded(input);
}

/** Run of show by the usual practice: template blocks end to end from the start time, setup before doors, buffers after blocks that tend to overrun. */
export function draftSchedule(input: EventInput): ScheduleDraft {
  const roles = assignRoles(input);
  const specs = programSpecs(input);

  const built = buildSchedule(
    specs,
    input.startTime,
    {
      minutes: setupMinutes(input),
      owner: roles.logistics,
      why: { agent: "workhorse", reason: `${setupMinutes(input)} minutes of setup for ${input.guests} guests.` },
    },
    { minutes: 45, owner: roles.logistics, why: { agent: "workhorse", reason: "Leave time to settle with vendors." } },
  );
  const blocks = withBuffers(built.blocks).blocks;
  if (built.dropped.length) {
    const last = blocks[blocks.length - 2];
    blocks[blocks.length - 2] = { ...last, note: `${last.note} Start earlier to fit ${built.dropped.map(inSentence).join(", ")} before midnight.`.trim() };
  }

  return {
    kind: "schedule",
    blocks: addSideTracks(blocks, {
      kids: input.constraints.kids
        ? {
            title: "Kids' corner with a host",
            owner: roles.program,
            note: "Runs alongside the adult program: crafts, games and a quiet spot.",
            reason: "Kids are coming; a parallel track keeps the main program on time.",
          }
        : undefined,
      weather: input.constraints.outdoor
        ? {
            title: "Weather call: tent or indoor backup",
            owner: roles.lead,
            note: "Check the forecast and the ground, then tell vendors where to set up.",
            reason: "Outdoor event: the rain decision happens before vendors unload.",
          }
        : undefined,
    }),
  };
}

export interface SideTrack {
  title: string;
  owner: string;
  note: string;
  reason: string;
}

/**
 * Adds the blocks that sit outside the main sequence: a kids' track running
 * alongside the longest adult block that starts before 20:00, and a weather
 * call in the half hour before setup.
 */
export function addSideTracks(main: ScheduleBlock[], sides: { kids?: SideTrack; weather?: SideTrack }): ScheduleBlock[] {
  const blocks = [...main];
  if (sides.kids) {
    const program = blocks.filter((b) => (b.kind === "program" || b.kind === "meal") && toMinutes(b.start) < 20 * 60);
    const pool = program.length ? program : blocks.filter((b) => b.kind !== "setup" && b.kind !== "wrap");
    const length = (b: ScheduleBlock) => toMinutes(b.end) - toMinutes(b.start);
    const anchor = pool.reduce<ScheduleBlock | undefined>((a, b) => (!a || length(b) > length(a) ? b : a), undefined);
    if (anchor) {
      const k = sides.kids;
      blocks.push({
        id: "kids",
        start: anchor.start,
        end: anchor.end,
        title: k.title,
        owner: k.owner,
        note: k.note,
        kind: "kids",
        why: { agent: "workhorse", reason: k.reason },
      });
    }
  }
  if (sides.weather && blocks.length) {
    const w = sides.weather;
    const setupStart = Math.min(...blocks.map((b) => toMinutes(b.start)));
    const start = Math.max(0, setupStart - 30);
    blocks.push({
      id: "weather",
      start: fromMinutes(start),
      end: fromMinutes(Math.max(start + 15, setupStart)),
      title: w.title,
      owner: w.owner,
      note: w.note,
      kind: "weather",
      why: { agent: "workhorse", reason: w.reason },
    });
  }
  return sortBlocks(blocks);
}

/** Time order; at equal start the main sequence comes before the kids' track. Stable for equal keys. */
export function sortBlocks<T extends { start: string; kind: string }>(blocks: T[]): T[] {
  return blocks
    .map((b, i) => ({ b, i }))
    .sort((x, y) => toMinutes(x.b.start) - toMinutes(y.b.start) || Number(x.b.kind === "kids") - Number(y.b.kind === "kids") || x.i - y.i)
    .map((x) => x.b);
}

export function taskSpecs(input: EventInput, budget: BudgetDraft | undefined, today: string): TaskSpec[] {
  const profile = PROFILES[input.eventType];
  const roles = assignRoles(input);
  const paid = new Set((budget?.lines ?? []).filter((l) => l.amount > 0).map((l) => l.category));
  const daysLeft = daysBetween(today, input.date);
  const specs: TaskSpec[] = [];
  for (const t of TASK_TEMPLATES) {
    const needed =
      t.category === "general" ||
      t.category === "contingency" ||
      (t.category === "dietary" ? input.constraints.dietary : paid.has(t.category as BudgetCategory));
    if (!needed) continue;
    const { lead, minLead } = scaledLead(t, profile);
    specs.push({
      title: t.title,
      category: t.category,
      lead,
      owner: roles[t.owner],
      why: {
        agent: "workhorse",
        reason:
          t.category === "dietary"
            ? "The brief mentions dietary needs."
            : `A ${profile.noun} usually does this ${lead} days ahead; ${minLead} days is the realistic minimum.`,
      },
    });
  }
  if (input.constraints.outdoor) {
    specs.push({
      title: "Check the forecast and make the weather call",
      category: "weather",
      lead: 2,
      owner: roles.lead,
      why: { agent: "workhorse", reason: "Outdoor event: decide on the tent two days out." },
    });
  }
  if (input.cancelledVendor) {
    const label = CATEGORY_LABEL[input.cancelledVendor].toLowerCase();
    specs.push({
      title: `Find and book a replacement for ${label}`,
      category: input.cancelledVendor,
      lead: Math.max(1, daysLeft - Math.min(2, daysLeft - 1)),
      owner: roles.lead,
      why: { agent: "workhorse", reason: "The original vendor cancelled; this blocks everything that depends on it." },
    });
  }
  return specs;
}

/** Bookings for every paid line, with the usual lead times counted back from the date and compressed into the days that are left. */
export function draftChecklist(input: EventInput, brief: Brief, budget: BudgetDraft | undefined): ChecklistDraft {
  const today = brief.context.today;
  const specs = taskSpecs(input, budget, today);
  const tasks = scheduleTasks(specs, input.date, today).map((t) =>
    t.rush
      ? {
          ...t,
          why: {
            agent: "workhorse" as const,
            reason: `${t.why.reason} Compressed to ${t.leadDays} days by the lead-time calculator because only ${brief.context.daysLeft} days are left.`,
          },
        }
      : t,
  );
  return { kind: "checklist", tasks };
}
