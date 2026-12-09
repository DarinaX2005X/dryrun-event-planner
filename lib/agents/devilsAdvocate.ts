import type { Draft, Escalation, EventInput, Issue, PlanContext, Verdict } from "../domain";
import { ESSENTIAL_SHARE, money, venueLeadDays } from "../context";
import { reviewDraft, USER_LEVEL_CHECKS, type Snapshot } from "../checks";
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

/** Amounts written in a rules message ("USD 1,250"), in order. */
function amountsIn(text: string): number[] {
  return [...text.matchAll(/[A-Z]{3}\s([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

/** Builds the "needs your decision" cards from what the agents could not settle. */
export function escalationsFor(input: EventInput, ctx: PlanContext, openIssues: Issue[]): Escalation[] {
  const out: Escalation[] = [];
  const cur = input.currency;
  const noun = PROFILES[input.eventType].noun;

  const essentials = openIssues.find((i) => i.checkId === "budget.essentials" && i.severity === "blocker");
  if (essentials) {
    const needed = Math.ceil((ctx.essentialPerGuest * input.guests) / ESSENTIAL_SHARE / 100) * 100;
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
    const gap = amountsIn(staff.evidence).at(-1) ?? 0;
    out.push({
      itemId: "schedule",
      question: "The day-of staff is not paid for",
      detail: `${staff.evidence} The agents cannot cut the staff the day needs without bringing the lines back, so this one is your call.`,
      options: [
        ...(gap > 0 ? [{ label: `Raise the budget to ${money(input.budget + gap, cur)}`, patch: { budget: input.budget + gap } }] : []),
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
