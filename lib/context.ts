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

/**
 * The one money format for every sentence the engine writes: the currency
 * symbol where it has one ("₹60,000", "$4,400"), whole amounts without cents,
 * and cents only for a small amount that really has them ("$12.50").
 */
export function money(amount: number, currency: string): string {
  const cents = Math.round(amount * 100) / 100;
  const digits = Math.abs(cents) < 100 && !Number.isInteger(cents) ? 2 : 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents);
}
