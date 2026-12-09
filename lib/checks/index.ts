import type { BudgetDraft, ChecklistDraft, Draft, EventInput, Issue, ItemId, PlanContext, ScheduleDraft } from "../domain";
import { ESSENTIAL_SHARE, money } from "../context";
import { inSentence } from "../text";
import { CATEGORY_CAP, CATEGORY_LABEL, DEFAULT_CAP, MIN_CONTINGENCY, PROFILES, TASK_TEMPLATES, scaledLead } from "../profiles";
import { formatDay, toMinutes } from "../tools/dates";

/**
 * Devil's Advocate hard checks. Each check is a pure function of the draft,
 * the brief and the other drafts, and returns issues with numeric evidence and
 * a concrete fix request. Blockers send work back; warnings are risks the user
 * should see.
 */

export interface Snapshot {
  budget?: BudgetDraft;
  schedule?: ScheduleDraft;
  checklist?: ChecklistDraft;
}

/** Checks the Workhorse cannot fix; they go to the user as a decision. */
export const USER_LEVEL_CHECKS = new Set(["budget.essentials", "checklist.tooSoon", "day.staffCost", "day.curfew"]);

/** Service charge plus sales tax usually missing from food and venue quotes: 15–25% service and 5–8% tax, taken at the low end together. */
export const FEE_SHARE = 0.2;

const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10);

function issue(itemId: ItemId, checkId: string, severity: Issue["severity"], title: string, evidence: string, fix: string): Issue {
  return { itemId, checkId, severity, title, evidence, fix, source: "rules" };
}

export function checkBudget(d: BudgetDraft, input: EventInput, ctx: PlanContext): Issue[] {
  const out: Issue[] = [];
  const cur = input.currency;
  const total = input.budget;
  const sum = d.lines.reduce((s, l) => s + l.amount, 0);
  const amountOf = (c: string) => d.lines.filter((l) => l.category === c).reduce((s, l) => s + l.amount, 0);
  const noun = PROFILES[input.eventType].noun;

  if (sum !== total) {
    const diff = total - sum;
    out.push(
      issue(
        "budget",
        "budget.sum",
        "blocker",
        "Budget lines do not add up",
        `The lines add up to ${money(sum, cur)} but the budget is ${money(total, cur)}, so ${money(Math.abs(diff), cur)} is ${diff > 0 ? "unassigned" : "overspent"}.`,
        `Make the lines add up to exactly ${money(total, cur)}.`,
      ),
    );
  }

  for (const l of d.lines) {
    if (l.amount < 0 || !Number.isFinite(l.amount)) {
      out.push(issue("budget", "budget.negative", "blocker", `${l.label} has an invalid amount`, `${l.label} is ${l.amount}.`, "Use amounts of zero or more."));
    }
    const cap = CATEGORY_CAP[l.category] ?? DEFAULT_CAP;
    // Food may pass its ceiling when it sits at the per-guest floor: feeding people beats the ratio.
    const atFoodFloor = l.category === "catering" && l.amount <= Math.ceil(ctx.cateringBand.min * input.guests) + 1;
    // One unit of slack covers whole-number rounding at the ceiling.
    if (total > 0 && l.amount > Math.ceil(cap * total) && !atFoodFloor) {
      out.push(
        issue(
          "budget",
          "budget.cap",
          "blocker",
          `${l.label} takes too much of the budget`,
          `${l.label} is ${money(l.amount, cur)}, ${pct(l.amount, total)}% of the budget. The sensible ceiling is ${Math.round(cap * 100)}%.`,
          `Bring ${l.label.toLowerCase()} down to ${Math.round(cap * 100)}% or less and move the difference to other lines.`,
        ),
      );
    }
  }

  const contingency = amountOf("contingency");
  const minContingency = input.cancelledVendor ? 0.1 : MIN_CONTINGENCY;
  if (contingency / total < minContingency - 1e-9) {
    out.push(
      issue(
        "budget",
        "budget.contingency",
        "blocker",
        contingency === 0 ? "No contingency set aside" : "Contingency is too thin",
        `Contingency is ${money(contingency, cur)} (${pct(contingency, total)}%).${input.cancelledVendor ? " A vendor just cancelled, and rebooking at short notice usually costs more." : ""}`,
        `Keep at least ${Math.round(minContingency * 100)}% (${money(Math.ceil(total * minContingency), cur)}) for surprises.`,
      ),
    );
  }

  const essentialsShort = !ctx.essentialsFit;
  if (essentialsShort) {
    out.push(
      issue(
        "budget",
        "budget.essentials",
        input.acceptLeanBudget ? "warning" : "blocker",
        "The budget cannot cover food and a venue for everyone",
        `${money(ctx.perGuest, cur)} per guest in total, while food and a venue for a ${noun} usually start at ${money(ctx.essentialPerGuest, cur)} per guest, before contingency and everything else.`,
        `Raise the budget to about ${money(Math.ceil((ctx.essentialPerGuest * input.guests) / ESSENTIAL_SHARE / 100) * 100, cur)} or cut the guest list.`,
      ),
    );
  }

  const catering = amountOf("catering");
  if (catering > 0 && !essentialsShort) {
    const perHead = catering / input.guests;
    if (perHead < ctx.cateringBand.min) {
      out.push(
        issue(
          "budget",
          "budget.cateringFloor",
          input.acceptLeanBudget ? "warning" : "blocker",
          "Food money per guest is too low",
          `Food and drinks get ${money(perHead, cur)} per guest. A ${noun} usually needs at least ${money(ctx.cateringBand.min, cur)} per guest.`,
          `Give food and drinks at least ${money(Math.ceil(ctx.cateringBand.min * input.guests), cur)} by trimming optional lines like decor, favors or photo.`,
        ),
      );
    } else if (perHead > ctx.cateringBand.max) {
      out.push(
        issue(
          "budget",
          "budget.cateringHigh",
          "warning",
          "Food spend per guest is unusually high",
          `${money(perHead, cur)} per guest, above the usual top of ${money(ctx.cateringBand.max, cur)}.`,
          "Check the quote, or move some of it to contingency.",
        ),
      );
    }
  }

  const venue = amountOf("venue");
  if (venue > 0 && venue / input.guests < ctx.venueMinPerGuest && !essentialsShort) {
    out.push(
      issue(
        "budget",
        "budget.venueFloor",
        "warning",
        "Venue money is tight for this crowd",
        `${money(venue / input.guests, cur)} of venue per guest; ${money(ctx.venueMinPerGuest, cur)} is a usual minimum.`,
        "Look at community halls, a host's home or a partner's office to stretch it.",
      ),
    );
  }

  // Quotes for food and venue rarely include the service charge (15–25%) and sales tax (5–8%);
  // if contingency cannot absorb them, the bill arrives bigger than the budget.
  const feeBase = catering + venue;
  const fees = Math.round(feeBase * FEE_SHARE);
  if (feeBase > 0 && contingency < fees && !essentialsShort) {
    out.push(
      issue(
        "budget",
        "budget.fees",
        "warning",
        "Service charges and tax are not covered",
        `Food and venue come to ${money(feeBase, cur)}. A typical ${Math.round(FEE_SHARE * 100)}% on top for service charge and tax is about ${money(fees, cur)}, but contingency is ${money(contingency, cur)}.`,
        `Ask every quote whether service and tax are included; if not, keep about ${money(fees, cur)} aside or lower the food line to leave room.`,
      ),
    );
  }

  const needLine: [keyof EventInput["constraints"], "kids" | "accessibility" | "weather"][] = [
    ["kids", "kids"],
    ["accessibility", "accessibility"],
    ["outdoor", "weather"],
  ];
  for (const [flag, cat] of needLine) {
    if (input.constraints[flag] && amountOf(cat) <= 0) {
      out.push(
        issue(
          "budget",
          `budget.need.${cat}`,
          "blocker",
          `Nothing set aside for ${CATEGORY_LABEL[cat].toLowerCase()}`,
          `The brief says ${flag === "outdoor" ? "the event is outdoors" : flag === "kids" ? "kids are coming" : "guests need accessibility support"}, but there is no ${CATEGORY_LABEL[cat]} line.`,
          `Add a ${CATEGORY_LABEL[cat]} line.`,
        ),
      );
    }
  }
  return out;
}

export function checkSchedule(d: ScheduleDraft, input: EventInput, _ctx: PlanContext, snap: Snapshot): Issue[] {
  const out: Issue[] = [];
  const blocks = d.blocks;
  if (blocks.length === 0) {
    return [issue("schedule", "schedule.empty", "blocker", "The schedule is empty", "No blocks were produced.", "Build a run of show from setup to wrap-up.")];
  }
  for (const b of blocks) {
    if (toMinutes(b.end) <= toMinutes(b.start)) {
      out.push(
        issue(
          "schedule",
          "schedule.duration",
          "blocker",
          `${b.title} has no time`,
          `${b.title} runs ${b.start}–${b.end}.`,
          "Give every block a start before its end.",
        ),
      );
    }
  }
  // Kids' blocks run as a parallel track, so they are left out of the sequence checks.
  const sequence = blocks.filter((b) => b.kind !== "kids");
  for (let i = 1; i < sequence.length; i++) {
    const a = sequence[i - 1];
    const b = sequence[i];
    if (toMinutes(b.start) < toMinutes(a.start)) {
      out.push(
        issue(
          "schedule",
          "schedule.order",
          "blocker",
          "Blocks are out of order",
          `${b.title} (${b.start}) is listed after ${a.title} (${a.start}).`,
          "Sort the blocks by start time.",
        ),
      );
    } else if (toMinutes(b.start) < toMinutes(a.end)) {
      out.push(
        issue(
          "schedule",
          "schedule.overlap",
          "blocker",
          `${b.title} overlaps ${a.title}`,
          `${a.title} runs ${a.start}–${a.end}, but ${b.title} starts at ${b.start}, ${toMinutes(a.end) - toMinutes(b.start)} minutes before it ends.`,
          `Start ${inSentence(b.title)} at ${a.end} or later and push the rest of the evening back.`,
        ),
      );
    } else if (toMinutes(b.start) - toMinutes(a.end) > 45) {
      out.push(
        issue(
          "schedule",
          "schedule.gap",
          "warning",
          `Guests wait between ${inSentence(a.title)} and ${inSentence(b.title)}`,
          `${toMinutes(b.start) - toMinutes(a.end)} minutes with nothing planned (${a.end}–${b.start}).`,
          "Close the gap or fill it with something.",
        ),
      );
    }
  }

  const has = (kind: string) => blocks.some((b) => b.kind === kind);
  const catering = snap.budget?.lines.find((l) => l.category === "catering")?.amount ?? 0;
  if (catering > 0 && !has("meal")) {
    out.push(
      issue(
        "schedule",
        "schedule.meal",
        "blocker",
        "Food is paid for but never served",
        "The budget has a food line, but no meal block is scheduled.",
        "Add a meal block.",
      ),
    );
  }
  if (input.constraints.kids && !has("kids")) {
    out.push(
      issue(
        "schedule",
        "schedule.kids",
        "blocker",
        "Nothing planned for the kids",
        "The brief says kids are coming, but no block keeps them busy.",
        "Add a kids' activity block during the longest adult part of the program.",
      ),
    );
  }
  if (input.constraints.outdoor && !has("weather")) {
    out.push(
      issue(
        "schedule",
        "schedule.weather",
        "blocker",
        "No weather call on the day",
        "The event is outdoors, but nobody decides on rain plans before guests arrive.",
        "Add a weather check before setup starts.",
      ),
    );
  }
  const last = sequence[sequence.length - 1];
  const program = sequence.filter((b) => b.kind !== "setup" && b.kind !== "wrap" && b.kind !== "weather");
  const lastProgram = program[program.length - 1];
  if (lastProgram && toMinutes(lastProgram.end) >= 23 * 60) {
    out.push(
      issue(
        "schedule",
        "schedule.late",
        "warning",
        "The program runs close to midnight",
        `${lastProgram.title} ends at ${lastProgram.end}, with guests arriving at ${input.startTime}.`,
        "Start earlier or cut a block so guests can get home.",
      ),
    );
  }
  if (input.constraints.kids && toMinutes(last.end) > 22 * 60) {
    out.push(
      issue(
        "schedule",
        "schedule.lateKids",
        "warning",
        "The day runs late for kids",
        `The schedule ends at ${last.end}.`,
        "Plan an earlier family part, or let families leave after dinner.",
      ),
    );
  }
  return out;
}

function minLeadFor(category: string, input: EventInput): number | undefined {
  const t = TASK_TEMPLATES.find((x) => x.category === category);
  return t ? scaledLead(t, PROFILES[input.eventType]).minLead : undefined;
}

export function checkChecklist(d: ChecklistDraft, input: EventInput, ctx: PlanContext, snap: Snapshot): Issue[] {
  const out: Issue[] = [];
  const tasks = d.tasks;

  const past = tasks.filter((t) => t.due < ctx.today);
  if (past.length > 0) {
    out.push(
      issue(
        "checklist",
        "checklist.past",
        "blocker",
        `${past.length} task${past.length > 1 ? "s are" : " is"} already overdue`,
        past
          .slice(0, 3)
          .map((t) => `"${t.title}" due ${formatDay(t.due)}`)
          .join("; ") + `${past.length > 3 ? `; and ${past.length - 3} more` : ""}. Today is ${formatDay(ctx.today)}.`,
        `Re-plan the deadlines into the ${ctx.daysLeft} days that are left and mark the squeezed ones as rush.`,
      ),
    );
  }
  const late = tasks.filter((t) => t.due >= input.date);
  if (late.length > 0) {
    out.push(
      issue(
        "checklist",
        "checklist.afterEvent",
        "blocker",
        "Deadlines fall on or after the event",
        late.map((t) => `"${t.title}" due ${formatDay(t.due)}`).join("; ") + ".",
        "Every task must be done before the event day.",
      ),
    );
  }
  const ownerless = tasks.filter((t) => !t.owner.trim());
  if (ownerless.length > 0) {
    out.push(
      issue(
        "checklist",
        "checklist.owner",
        "blocker",
        "Tasks without an owner",
        ownerless.map((t) => `"${t.title}"`).join(", "),
        "Give every task one named owner.",
      ),
    );
  }

  const taskCats = new Set(tasks.map((t) => t.category));
  for (const line of snap.budget?.lines ?? []) {
    if (line.amount > 0 && line.category !== "contingency" && !taskCats.has(line.category)) {
      out.push(
        issue(
          "checklist",
          `checklist.cover.${line.category}`,
          "blocker",
          `Nobody is booking ${line.label.toLowerCase()}`,
          `The budget sets aside ${money(line.amount, input.currency)} for ${line.label.toLowerCase()}, but no task books or orders it.`,
          `Add a task to book ${line.label.toLowerCase()} with an owner and a deadline.`,
        ),
      );
    }
  }
  if (input.constraints.dietary && !taskCats.has("dietary")) {
    out.push(
      issue(
        "checklist",
        "checklist.dietary",
        "blocker",
        "Dietary needs are never collected",
        "The brief mentions dietary needs, but no task collects them or tells the caterer.",
        "Add a task to collect dietary needs with RSVPs and send them to the caterer.",
      ),
    );
  }
  if (input.constraints.outdoor && !tasks.some((t) => /weather/i.test(t.title))) {
    out.push(
      issue(
        "checklist",
        "checklist.weather",
        "blocker",
        "No one checks the forecast",
        "Outdoor event, but no task to check the forecast and make the rain call.",
        "Add a weather call task two days before.",
      ),
    );
  }
  if (input.cancelledVendor && !tasks.some((t) => t.category === input.cancelledVendor && /replace/i.test(t.title))) {
    out.push(
      issue(
        "checklist",
        "checklist.replace",
        "blocker",
        `No plan to replace the ${CATEGORY_LABEL[input.cancelledVendor].toLowerCase()} vendor`,
        `${CATEGORY_LABEL[input.cancelledVendor]} cancelled and nothing in the checklist finds a replacement.`,
        "Add an urgent replacement task due within two days.",
      ),
    );
  }

  // The bookings the day cannot happen without: if even their shortest realistic lead time no longer fits, only the user can decide.
  const window = Math.max(0, ctx.daysLeft - 1);
  const paid = snap.budget ? new Set(snap.budget.lines.filter((l) => l.amount > 0).map((l) => l.category as string)) : undefined;
  const essentials = (["venue", "catering"] as const)
    .filter((c) => (paid ? paid.has(c) : true) && input.cancelledVendor !== c)
    .map((c) => ({ c, min: minLeadFor(c, input) ?? 0 }))
    .filter((x) => window < x.min);
  if (essentials.length > 0) {
    const noun = PROFILES[input.eventType].noun;
    out.push(
      issue(
        "checklist",
        "checklist.tooSoon",
        input.acceptShortNotice ? "warning" : "blocker",
        `${formatDay(input.date)} is closer than a ${noun} can usually be booked`,
        `${ctx.daysLeft === 1 ? "1 day is" : `${ctx.daysLeft} days are`} left. ${essentials
          .map((x) => `${CATEGORY_LABEL[x.c]} for a ${noun} usually needs at least ${x.min} days`)
          .join(", and ")}.`,
        "Move the date, or keep it and book whoever still has the day free, at rush prices.",
      ),
    );
  }
  const tooSoon = new Set<string>(essentials.map((x) => x.c));

  const squeezed = tasks
    .map((t) => ({ t, min: minLeadFor(t.category, input) }))
    .filter(
      (x): x is { t: (typeof tasks)[number]; min: number } =>
        x.min !== undefined && x.t.rush && x.t.leadDays < x.min && !/replace/i.test(x.t.title) && !tooSoon.has(x.t.category),
    );
  for (const { t, min } of squeezed.slice(0, 4)) {
    out.push(
      issue(
        "checklist",
        `checklist.lead.${t.category}`,
        "warning",
        `Very little time to ${inSentence(t.title)}`,
        `It is due ${t.leadDays} day${t.leadDays === 1 ? "" : "s"} before the event; this usually needs at least ${min} days.`,
        "Expect fewer options and rush fees. Start today, or consider moving the date.",
      ),
    );
  }
  return out;
}

export function reviewDraft(draft: Draft, input: EventInput, ctx: PlanContext, snap: Snapshot): Issue[] {
  switch (draft.kind) {
    case "budget":
      return checkBudget(draft, input, ctx);
    case "schedule":
      return checkSchedule(draft, input, ctx, snap);
    case "checklist":
      return checkChecklist(draft, input, ctx, snap);
  }
}

/** 0..100: starts at 100, blockers cost 25, warnings cost 6. */
export function healthScore(issues: Issue[]): number {
  const cost = issues.reduce((s, i) => s + (i.severity === "blocker" ? 25 : 6), 0);
  return Math.max(0, 100 - cost);
}
