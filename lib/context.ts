import type { EventInput, PlanContext } from "./domain";
import { PROFILES, TASK_TEMPLATES, scaledLead, toLocal, USD_RATE } from "./profiles";
import { daysBetween } from "./tools/dates";

/** Share of the budget food and venue may take together; the rest covers contingency and everything else. */
export const ESSENTIAL_SHARE = 0.85;

/** Lead time the venue booking needs for this event type, in days. */
export function venueLeadDays(input: EventInput): number {
  const venue = TASK_TEMPLATES.find((t) => t.category === "venue");
  if (!venue) return 30;
  return scaledLead(venue, PROFILES[input.eventType]).lead;
}

/** The shared numbers every agent reasons from. Pure: same input and day, same context. */
export function buildContext(input: EventInput, today: string): PlanContext {
  const profile = PROFILES[input.eventType];
  const daysLeft = daysBetween(today, input.date);
  const venueLead = venueLeadDays(input);
  const pace: PlanContext["pace"] =
    daysLeft >= venueLead ? "comfortable" : daysLeft >= venueLead * 0.4 && daysLeft >= 14 ? "tight" : daysLeft >= 7 ? "rushed" : "last-minute";

  const perGuest = input.budget / input.guests;
  const perGuestUsd = perGuest / USD_RATE[input.currency];
  const cateringShare = (profile.shares.catering ?? 35) / 100;
  const typicalPerGuestUsd = profile.cateringUsd.typical / cateringShare;
  const budgetTier: PlanContext["budgetTier"] =
    perGuestUsd < typicalPerGuestUsd * 0.75 ? "lean" : perGuestUsd > typicalPerGuestUsd * 1.6 ? "generous" : "standard";

  const cateringBand = {
    min: toLocal(profile.cateringUsd.min, input.currency),
    typical: toLocal(profile.cateringUsd.typical, input.currency),
    max: toLocal(profile.cateringUsd.max, input.currency),
  };
  const venueMinPerGuest = toLocal(profile.venueMinUsd, input.currency);

  return {
    today,
    currency: input.currency,
    daysLeft,
    pace,
    perGuest,
    perGuestUsd,
    budgetTier,
    essentialPerGuest: cateringBand.min + venueMinPerGuest,
    essentialsFit: perGuest * ESSENTIAL_SHARE >= cateringBand.min + venueMinPerGuest,
    cateringBand,
    venueMinPerGuest,
  };
}

/** Money formatting shared by agents, checks and UI. */
export function money(amount: number, currency: string): string {
  const digits = Math.abs(amount) < 100 && amount % 1 !== 0 ? 2 : 0;
  return `${currency} ${amount.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
