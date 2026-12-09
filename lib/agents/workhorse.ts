import type { BudgetCategory, BudgetDraft, BudgetLine, Brief, ChecklistDraft, EventInput, Issue, ScheduleBlock, ScheduleDraft } from "../domain";
import { money } from "../context";
import { CATEGORY_CAP, CATEGORY_LABEL, DEFAULT_CAP, MIN_CONTINGENCY, OPTIONAL_CATEGORIES, PROFILES, TASK_TEMPLATES, scaledLead } from "../profiles";
import { allocate } from "../tools/allocator";
import { FEE_SHARE } from "../checks";
import { buildSchedule, type BlockSpec } from "../tools/scheduleBuilder";
import { scheduleTasks, type TaskSpec } from "../tools/checklistBuilder";
import { addDays, daysBetween, fromMinutes, toMinutes } from "../tools/dates";
import { setupNeeded, withBuffers } from "../dayrun";
import { assignRoles } from "./mastermind";

/**
 * Workhorse, rules-engine executor. The first draft follows the event-type
 * template the way a junior planner would (template shares, the venue's usual
 * slot times, textbook lead times). Revisions run the real tools with the
 * Devil's Advocate feedback, which is what the review loop is for.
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

export function draftBudget(input: EventInput, brief: Brief, mode: DraftMode, issues: Issue[] = []): BudgetDraft {
  const ctx = brief.context;
  const total = input.budget;
  const weights = budgetWeights(input, mode);
  const weightSum = Object.values(weights).reduce((s, v) => s + (v ?? 0), 0);
  const noun = PROFILES[input.eventType].noun;

  if (mode === "first") {
    // Template shares, each rounded on its own, contingency left for later.
    const lines = (Object.keys(weights) as BudgetCategory[])
      .filter((c) => c !== "contingency")
      .map((c) => {
        const share = (weights[c] ?? 0) / weightSum;
        return line(c, Math.round((total * share) / 10) * 10, "", `Typical share for a ${noun}: ${Math.round(share * 100)}%.`);
      });
    return { kind: "budget", total, lines };
  }

  const minContingency = input.cancelledVendor ? 0.1 : MIN_CONTINGENCY;
  const floors: Partial<Record<BudgetCategory, number>> = { contingency: Math.ceil(total * minContingency) };
  const essentialsFit = ctx.essentialsFit;
  if (essentialsFit) {
    floors.catering = Math.ceil(ctx.cateringBand.min * input.guests);
    if (weights.venue) floors.venue = Math.ceil(ctx.venueMinPerGuest * input.guests);
  }
  const caps: Partial<Record<BudgetCategory, number>> = {};
  for (const c of Object.keys(weights) as BudgetCategory[]) caps[c] = CATEGORY_CAP[c] ?? DEFAULT_CAP;

  let alloc = allocate({ total, weights, floors, caps });
  // Quotes for food and venue rarely include service charge and tax: reserve them in contingency when the money allows.
  const feesFor = (a: typeof alloc) => Math.ceil(((a.amounts.catering ?? 0) + (a.amounts.venue ?? 0)) * FEE_SHARE);
  let feesReserved = false;
  if (essentialsFit && (alloc.amounts.contingency ?? 0) < feesFor(alloc)) {
    const withFees = allocate({ total, weights, floors: { ...floors, contingency: Math.max(floors.contingency ?? 0, feesFor(alloc)) }, caps });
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
      let reason = `${share}% of the budget, set by the allocator from the ${noun} template.`;
      let note = "";
      if (c === "catering") {
        note = `${money(amount / input.guests, input.currency)} per guest`;
        if (feedback.has("budget.cateringFloor") || floors.catering)
          reason = `Raised to at least ${money(ctx.cateringBand.min, input.currency)} per guest so nobody goes hungry.`;
      }
      if (c === "venue") note = `${money(amount / input.guests, input.currency)} per guest`;
      if (c === "contingency")
        reason = `Kept at ${share}% for surprises${input.cancelledVendor ? " and rush fees after the cancellation" : ""}${feesReserved ? `, including about ${Math.round(FEE_SHARE * 100)}% service charge and tax on food and venue quotes` : ""}.`;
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

export function draftSchedule(input: EventInput, brief: Brief, mode: DraftMode): ScheduleDraft {
  const profile = PROFILES[input.eventType];
  const roles = assignRoles(input);
  const specs = programSpecs(input);

  if (mode === "first") {
    // Lays blocks end to end, but keeps the venue's usual slot times for anchored blocks.
    const usualStart = toMinutes(profile.defaultStart);
    let cursor = toMinutes(input.startTime);
    const blocks: ScheduleBlock[] = [];
    const setup = setupMinutes(input);
    blocks.push({
      id: "setup",
      start: fromMinutes(cursor - setup),
      end: fromMinutes(cursor),
      title: "Setup and vendor arrival",
      owner: roles.logistics,
      note: "",
      kind: "setup",
      why: { agent: "workhorse", reason: "Vendors need time before doors open." },
    });
    profile.program.forEach((b, i) => {
      const start = b.usualAt !== undefined ? usualStart + b.usualAt : cursor;
      blocks.push({
        id: `b${i + 1}`,
        start: fromMinutes(start),
        end: fromMinutes(start + b.minutes),
        title: b.title,
        owner: b.owner,
        note: specs[i].note ?? "",
        kind: b.kind,
        why: {
          agent: "workhorse",
          reason: b.usualAt !== undefined ? `Kept the venue's usual slot at ${fromMinutes(usualStart + b.usualAt)}.` : `Standard ${b.minutes}-minute slot.`,
        },
      });
      cursor = start + b.minutes;
    });
    blocks.push({
      id: "wrap",
      start: fromMinutes(cursor),
      end: fromMinutes(cursor + 45),
      title: "Wrap-up and load out",
      owner: roles.logistics,
      note: "",
      kind: "wrap",
      why: { agent: "workhorse", reason: "Leave time to settle with vendors." },
    });
    return { kind: "schedule", blocks };
  }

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
    blocks[blocks.length - 2] = { ...last, note: `${last.note} Start earlier to fit ${built.dropped.join(", ").toLowerCase()} before midnight.`.trim() };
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

export function taskSpecs(input: EventInput, budget: BudgetDraft | undefined, mode: DraftMode, today: string): TaskSpec[] {
  const profile = PROFILES[input.eventType];
  const roles = assignRoles(input);
  const paid = new Set((budget?.lines ?? []).filter((l) => l.amount > 0).map((l) => l.category));
  const daysLeft = daysBetween(today, input.date);
  const specs: TaskSpec[] = [];
  for (const t of TASK_TEMPLATES) {
    const needed =
      t.category === "general" ||
      t.category === "contingency" ||
      (t.category === "dietary" ? mode !== "first" && input.constraints.dietary : paid.has(t.category as BudgetCategory));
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
  if (mode !== "first" && input.constraints.outdoor) {
    specs.push({
      title: "Check the forecast and make the weather call",
      category: "weather",
      lead: 2,
      owner: roles.lead,
      why: { agent: "workhorse", reason: "Outdoor event: decide on the tent two days out." },
    });
  }
  if (mode !== "first" && input.cancelledVendor) {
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

export function draftChecklist(input: EventInput, brief: Brief, budget: BudgetDraft | undefined, mode: DraftMode): ChecklistDraft {
  const today = brief.context.today;
  const specs = taskSpecs(input, budget, mode, today);
  if (mode === "first") {
    // Textbook lead times straight from the template, no matter how close the date is.
    const tasks = specs
      .map((s, i) => ({
        id: `t${i + 1}`,
        title: s.title,
        due: addDays(input.date, -s.lead),
        owner: s.owner,
        category: s.category,
        leadDays: s.lead,
        rush: false,
        why: s.why,
      }))
      .sort((a, b) => a.due.localeCompare(b.due));
    return { kind: "checklist", tasks };
  }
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
