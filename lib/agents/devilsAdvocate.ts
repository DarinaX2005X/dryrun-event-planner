import type { Draft, Escalation, EventInput, Issue, PlanContext, Verdict } from "../domain";
import { buildContext, ESSENTIAL_SHARE, money, venueLeadDays } from "../context";
import { checkBudget, reviewDraft, USER_LEVEL_CHECKS, type Snapshot } from "../checks";
import { draftBudget } from "./workhorse";
import { addDays, formatDay } from "../tools/dates";
import { PROFILES } from "../profiles";

/** Runs the hard checks for one draft and turns them into a verdict. */
export function judge(draft: Draft, input: EventInput, ctx: PlanContext, snap: Snapshot, round: number, maxRounds: number, extra: Issue[] = []): Verdict {
  const issues = [...reviewDraft(draft, input, ctx, snap), ...extra];
  const blockers = issues.filter((i) => i.severity === "blocker");
  let outcome: Verdict["outcome"] = "approved";
  if (blockers.length > 0) {
    const onlyUserLevel = blockers.every((b) => USER_LEVEL_CHECKS.has(b.checkId));
    outcome = onlyUserLevel || round >= maxRounds ? "escalated" : "sent_back";
  }
  return { itemId: draft.kind, round, outcome, issues };
}

/**
 * The smallest budget, in whole hundreds, at which the Workhorse's revised
 * split passes every budget check and pays the day-of staff from its own line.
 * It drafts and checks the real budget at each step, so a "Raise the budget"
 * option settles what it promises to settle.
 */
export function budgetThatSettles(input: EventInput, today: string, staffCost: number): number {
  const settles = (budget: number) => {
    const next: EventInput = { ...input, budget, acceptLeanBudget: false };
    const context = buildContext(next, today);
    if (!context.essentialsFit) return false;
    const draft = draftBudget(next, { context }, "revise", [], staffCost);
    const staffLine = draft.lines.filter((l) => l.category === "staffing").reduce((s, l) => s + l.amount, 0);
    return staffLine >= staffCost && !checkBudget(draft, next, context).some((i) => i.severity === "blocker");
  };
  const hundreds = (n: number) => Math.ceil(n / 100);
  const essentials = (buildContext(input, today).essentialPerGuest * input.guests) / ESSENTIAL_SHARE;
  // Steps of whole hundreds: double until the split settles, then narrow down to the smallest one that does.
  let low = hundreds(Math.max(input.budget + 1, essentials)) - 1;
  let high = low + 1;
  for (let doublings = 0; !settles(high * 100); doublings++) {
    if (doublings >= 12) return high * 100;
    low = high;
    high *= 2;
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (settles(mid * 100)) high = mid;
    else low = mid;
  }
  return high * 100;
}

/** Builds the "needs your decision" cards from what the agents could not settle. `staffCost` is what the day-of staff costs. */
export function escalationsFor(input: EventInput, ctx: PlanContext, openIssues: Issue[], staffCost = 0): Escalation[] {
  const out: Escalation[] = [];
  const cur = input.currency;
  const noun = PROFILES[input.eventType].noun;
  let settles: number | undefined;
  const raiseTo = () => (settles ??= budgetThatSettles(input, ctx.today, staffCost));

  const essentials = openIssues.find((i) => i.checkId === "budget.essentials" && i.severity === "blocker");
  if (essentials) {
    const needed = raiseTo();
    const affordable = Math.max(2, Math.floor((input.budget * ESSENTIAL_SHARE) / ctx.essentialPerGuest));
    out.push({
      itemId: "budget",
      question: "The money does not stretch to this guest list",
      detail: `${essentials.evidence} The agents can move money between lines, but they cannot make it appear, so this one is your call.`,
      options: [
        { label: `Raise the budget to ${money(needed, cur)}`, patch: { budget: needed } },
        { label: `Invite ${affordable} guests instead of ${input.guests}`, patch: { guests: affordable } },
        { label: "Keep both and plan it lean", patch: { acceptLeanBudget: true } },
      ],
    });
  }

  const staff = openIssues.find((i) => i.checkId === "day.staffCost" && i.severity === "blocker");
  if (staff) {
    const needed = staffCost > 0 ? raiseTo() : 0;
    out.push({
      itemId: "schedule",
      question: "The day-of staff is not paid for",
      detail: `${staff.evidence} The agents cannot cut the staff the day needs without bringing the lines back, so this one is your call.`,
      options: [
        ...(needed > input.budget ? [{ label: `Raise the budget to ${money(needed, cur)}`, patch: { budget: needed } }] : []),
        { label: "Keep the budget and plan it lean", patch: { acceptLeanBudget: true } },
      ],
    });
  }

  const leadWarnings = openIssues.filter((i) => i.checkId.startsWith("checklist.lead."));
  const tooSoon = openIssues.find((i) => i.checkId === "checklist.tooSoon" && i.severity === "blocker");
  const comfortable = addDays(ctx.today, Math.max(venueLeadDays(input), 14));
  if (tooSoon) {
    out.push({
      itemId: "checklist",
      question: `Keep ${formatDay(input.date)} or move the ${noun}?`,
      detail: `${tooSoon.evidence} The agents can squeeze the deadlines, but they cannot make a venue or caterer free on a date that is this close, so this one is your call.`,
      options: [
        { label: `Move it to ${formatDay(comfortable)}`, patch: { date: comfortable } },
        { label: "Keep the date and book what is still free", patch: { acceptShortNotice: true } },
      ],
    });
  } else if ((ctx.pace === "rushed" || ctx.pace === "last-minute") && leadWarnings.length > 0) {
    out.push({
      itemId: "checklist",
      question: `Keep ${formatDay(input.date)} or move the ${noun}?`,
      detail: `${leadWarnings.length} booking${leadWarnings.length > 1 ? "s are" : " is"} squeezed below the usual minimum lead time. The plan works if vendors have openings, but rush fees and limited choice are likely.`,
      options: [{ label: `Move it to ${formatDay(comfortable)}`, patch: { date: comfortable } }],
    });
  }

  const stuck = openIssues.filter((i) => i.severity === "blocker" && !USER_LEVEL_CHECKS.has(i.checkId));
  for (const s of stuck.slice(0, 2)) {
    out.push({
      itemId: s.itemId,
      question: s.title,
      detail: `${s.evidence} The agents ran out of review rounds on this. Suggested fix: ${s.fix}`,
      options: [],
    });
  }
  return out;
}
