import type { BudgetCategory, Currency, EventType, ScheduleBlock } from "./domain";

/**
 * Planning knowledge the agents share: typical budget shares, per-guest cost
 * bands and run-of-show templates for each event type. Money bands are in USD
 * and converted with approximate exchange rates; they describe typical
 * mid-market costs, not quotes.
 */

export const USD_RATE: Record<Currency, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  INR: 84,
  JPY: 150,
  AUD: 1.5,
  CAD: 1.37,
  SGD: 1.34,
  AED: 3.67,
  KZT: 500,
};

export const CATEGORY_LABEL: Record<BudgetCategory, string> = {
  venue: "Venue",
  catering: "Food and drinks",
  decor: "Decor and flowers",
  entertainment: "Music and entertainment",
  photo: "Photo and video",
  av: "Sound, screens and AV",
  staffing: "Staff and volunteers",
  attire: "Outfits",
  stationery: "Invitations and printing",
  transport: "Transport",
  favors: "Gifts and favors",
  kids: "Kids' corner",
  accessibility: "Access and interpreters",
  weather: "Tent and rain backup",
  contingency: "Contingency",
};

/** Highest sensible share of the whole budget for one category. */
export const CATEGORY_CAP: Partial<Record<BudgetCategory, number>> = {
  venue: 0.45,
  catering: 0.55,
  contingency: 0.2,
};
export const DEFAULT_CAP = 0.25;
export const MIN_CONTINGENCY = 0.05;

/** Categories that can shrink to zero when money is tight. */
export const OPTIONAL_CATEGORIES: BudgetCategory[] = ["favors", "decor", "photo", "entertainment", "attire", "transport"];

export interface Band {
  min: number;
  typical: number;
  max: number;
}

export interface ScheduleTemplateBlock {
  title: string;
  minutes: number;
  owner: string;
  kind: ScheduleBlock["kind"];
  /** Minutes after the template's usual start at which a venue normally runs this slot. */
  usualAt?: number;
}

export interface EventProfile {
  label: string;
  noun: string;
  defaultStart: string;
  shares: Partial<Record<BudgetCategory, number>>;
  cateringUsd: Band;
  venueMinUsd: number;
  leadScale: number;
  program: ScheduleTemplateBlock[];
}

export const PROFILES: Record<EventType, EventProfile> = {
  wedding: {
    label: "Wedding",
    noun: "wedding",
    defaultStart: "15:00",
    shares: { venue: 22, catering: 38, decor: 8, entertainment: 7, photo: 10, attire: 6, stationery: 2, transport: 2, contingency: 5 },
    cateringUsd: { min: 35, typical: 70, max: 160 },
    venueMinUsd: 12,
    leadScale: 1,
    program: [
      { title: "Guests arrive", minutes: 30, owner: "Ushers", kind: "guests" },
      { title: "Ceremony", minutes: 45, owner: "Officiant", kind: "program" },
      { title: "Drinks and photos", minutes: 75, owner: "Photographer", kind: "guests" },
      { title: "Dinner", minutes: 90, owner: "Caterer", kind: "meal", usualAt: 150 },
      { title: "Toasts and speeches", minutes: 30, owner: "MC", kind: "program", usualAt: 240 },
      { title: "First dance and party", minutes: 150, owner: "DJ", kind: "program" },
    ],
  },
  birthday: {
    label: "Birthday party",
    noun: "birthday party",
    defaultStart: "18:00",
    shares: { venue: 25, catering: 40, decor: 10, entertainment: 12, photo: 3, favors: 3, contingency: 7 },
    cateringUsd: { min: 12, typical: 25, max: 60 },
    venueMinUsd: 5,
    leadScale: 0.3,
    program: [
      { title: "Guests arrive", minutes: 30, owner: "Host", kind: "guests" },
      { title: "Food and drinks", minutes: 75, owner: "Caterer", kind: "meal", usualAt: 30 },
      { title: "Cake and toast", minutes: 20, owner: "Host", kind: "program", usualAt: 90 },
      { title: "Games and music", minutes: 90, owner: "DJ", kind: "program" },
    ],
  },
  conference: {
    label: "Conference",
    noun: "conference",
    defaultStart: "09:00",
    shares: { venue: 30, catering: 25, av: 18, staffing: 8, stationery: 5, photo: 4, transport: 3, contingency: 7 },
    cateringUsd: { min: 20, typical: 40, max: 90 },
    venueMinUsd: 15,
    leadScale: 1,
    program: [
      { title: "Registration and coffee", minutes: 45, owner: "Registration desk", kind: "guests" },
      { title: "Opening keynote", minutes: 45, owner: "Program lead", kind: "program" },
      { title: "Talks, block one", minutes: 105, owner: "Program lead", kind: "program" },
      { title: "Lunch", minutes: 60, owner: "Caterer", kind: "meal", usualAt: 180 },
      { title: "Talks, block two", minutes: 120, owner: "Program lead", kind: "program" },
      { title: "Panel and closing remarks", minutes: 45, owner: "MC", kind: "program", usualAt: 420 },
      { title: "Networking drinks", minutes: 60, owner: "Caterer", kind: "guests" },
    ],
  },
  corporate: {
    label: "Company party",
    noun: "company party",
    defaultStart: "18:30",
    shares: { venue: 25, catering: 40, entertainment: 12, decor: 8, photo: 5, transport: 3, contingency: 7 },
    cateringUsd: { min: 25, typical: 50, max: 120 },
    venueMinUsd: 10,
    leadScale: 0.6,
    program: [
      { title: "Welcome drinks", minutes: 45, owner: "Host", kind: "guests" },
      { title: "Leadership remarks", minutes: 20, owner: "MC", kind: "program", usualAt: 45 },
      { title: "Dinner", minutes: 75, owner: "Caterer", kind: "meal" },
      { title: "Awards", minutes: 30, owner: "MC", kind: "program", usualAt: 120 },
      { title: "Music and dancing", minutes: 120, owner: "DJ", kind: "program" },
    ],
  },
  meetup: {
    label: "Community meetup",
    noun: "meetup",
    defaultStart: "18:30",
    shares: { venue: 15, catering: 45, av: 15, stationery: 5, favors: 10, contingency: 10 },
    cateringUsd: { min: 8, typical: 15, max: 35 },
    venueMinUsd: 2,
    leadScale: 0.3,
    program: [
      { title: "Doors open, pizza and drinks", minutes: 30, owner: "Host", kind: "meal" },
      { title: "Welcome and announcements", minutes: 10, owner: "Host", kind: "program" },
      { title: "Talks", minutes: 60, owner: "Speakers", kind: "program", usualAt: 30 },
      { title: "Q&A", minutes: 20, owner: "Host", kind: "program" },
      { title: "Networking", minutes: 45, owner: "Host", kind: "guests" },
    ],
  },
  workshop: {
    label: "Workshop",
    noun: "workshop",
    defaultStart: "10:00",
    shares: { venue: 30, catering: 25, av: 10, stationery: 15, staffing: 10, contingency: 10 },
    cateringUsd: { min: 10, typical: 20, max: 45 },
    venueMinUsd: 6,
    leadScale: 0.4,
    program: [
      { title: "Check-in and coffee", minutes: 30, owner: "Facilitator", kind: "guests" },
      { title: "Session one", minutes: 90, owner: "Facilitator", kind: "program" },
      { title: "Lunch", minutes: 45, owner: "Caterer", kind: "meal", usualAt: 120 },
      { title: "Session two", minutes: 90, owner: "Facilitator", kind: "program" },
      { title: "Wrap-up and feedback", minutes: 20, owner: "Facilitator", kind: "program" },
    ],
  },
  babyShower: {
    label: "Baby shower",
    noun: "baby shower",
    defaultStart: "13:00",
    shares: { venue: 20, catering: 40, decor: 15, favors: 10, photo: 5, contingency: 10 },
    cateringUsd: { min: 10, typical: 22, max: 50 },
    venueMinUsd: 3,
    leadScale: 0.3,
    program: [
      { title: "Guests arrive", minutes: 30, owner: "Host", kind: "guests" },
      { title: "Brunch", minutes: 60, owner: "Caterer", kind: "meal", usualAt: 30 },
      { title: "Games", minutes: 45, owner: "Host", kind: "program" },
      { title: "Gift opening", minutes: 40, owner: "Host", kind: "program", usualAt: 120 },
    ],
  },
  graduation: {
    label: "Graduation party",
    noun: "graduation party",
    defaultStart: "17:00",
    shares: { venue: 20, catering: 40, decor: 10, entertainment: 10, photo: 8, stationery: 4, contingency: 8 },
    cateringUsd: { min: 12, typical: 28, max: 60 },
    venueMinUsd: 4,
    leadScale: 0.4,
    program: [
      { title: "Guests arrive", minutes: 30, owner: "Host", kind: "guests" },
      { title: "Dinner", minutes: 75, owner: "Caterer", kind: "meal", usualAt: 30 },
      { title: "Speeches and slideshow", minutes: 30, owner: "MC", kind: "program", usualAt: 90 },
      { title: "Music and party", minutes: 120, owner: "DJ", kind: "program" },
    ],
  },
};

export interface TaskTemplate {
  title: string;
  category: BudgetCategory | "general" | "dietary";
  /** Typical lead time in days for a large event (scaled by the profile's leadScale). */
  lead: number;
  /** Shortest lead time that is still realistic, in days. */
  minLead: number;
  owner: "lead" | "logistics" | "program" | "finance";
}

export const TASK_TEMPLATES: TaskTemplate[] = [
  { title: "Book the venue and pay the deposit", category: "venue", lead: 150, minLead: 14, owner: "lead" },
  { title: "Book catering and agree on the menu", category: "catering", lead: 90, minLead: 7, owner: "logistics" },
  { title: "Book the photographer", category: "photo", lead: 90, minLead: 5, owner: "program" },
  { title: "Book music or entertainment", category: "entertainment", lead: 75, minLead: 5, owner: "program" },
  { title: "Book sound, screens and an AV technician", category: "av", lead: 60, minLead: 5, owner: "logistics" },
  { title: "Order outfits and book fittings", category: "attire", lead: 90, minLead: 10, owner: "lead" },
  { title: "Send invitations or open registration", category: "stationery", lead: 60, minLead: 4, owner: "program" },
  { title: "Hire staff and brief volunteers", category: "staffing", lead: 30, minLead: 4, owner: "logistics" },
  { title: "Order decor and flowers", category: "decor", lead: 30, minLead: 3, owner: "program" },
  { title: "Arrange guest transport", category: "transport", lead: 30, minLead: 4, owner: "logistics" },
  { title: "Order gifts and favors", category: "favors", lead: 21, minLead: 4, owner: "program" },
  { title: "Book a host for the kids' corner", category: "kids", lead: 21, minLead: 3, owner: "program" },
  { title: "Confirm step-free access, seating and an interpreter", category: "accessibility", lead: 30, minLead: 4, owner: "logistics" },
  { title: "Reserve a tent or an indoor backup space", category: "weather", lead: 30, minLead: 3, owner: "logistics" },
  { title: "Collect RSVPs and lock the head count", category: "general", lead: 14, minLead: 2, owner: "lead" },
  { title: "Collect dietary needs and send them to the caterer", category: "dietary", lead: 10, minLead: 2, owner: "logistics" },
  { title: "Confirm timings with every vendor", category: "general", lead: 4, minLead: 1, owner: "logistics" },
  { title: "Pay final balances", category: "contingency", lead: 3, minLead: 1, owner: "finance" },
];

export function toLocal(usd: number, currency: Currency): number {
  return usd * USD_RATE[currency];
}

export function scaledLead(template: TaskTemplate, profile: EventProfile): { lead: number; minLead: number } {
  const lead = Math.max(1, Math.round(template.lead * (template.lead > 14 ? profile.leadScale : 1)));
  const minLead = Math.max(1, Math.round(template.minLead * Math.max(profile.leadScale, 0.5)));
  return { lead: Math.max(lead, minLead), minLead };
}
