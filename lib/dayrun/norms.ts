import type { EventType, Staffing } from "../domain";

/**
 * Operating norms for the day-of simulation. Each one is a planning rule of
 * thumb used by caterers and event staffing agencies, stated with where it
 * comes from so the product can show it under "Why?". They are deliberately
 * mid-range: the simulator is meant to find the plan that breaks under
 * ordinary conditions, not under a worst case.
 */

export interface Norm {
  label: string;
  value: string;
  source: string;
}

/** Drinks one guest orders per hour: the first hour after arriving, and every hour after that. */
export interface DrinkNorm {
  firstHour: number;
  perHour: number;
  /** What the drinks counter is called for this event type. */
  station: "bar" | "coffee station";
}

export const DRINKS: Record<EventType, DrinkNorm> = {
  wedding: { firstHour: 2, perHour: 1, station: "bar" },
  birthday: { firstHour: 2, perHour: 1, station: "bar" },
  corporate: { firstHour: 2, perHour: 1, station: "bar" },
  graduation: { firstHour: 1.5, perHour: 0.75, station: "bar" },
  meetup: { firstHour: 1.5, perHour: 0.75, station: "bar" },
  babyShower: { firstHour: 1, perHour: 0.5, station: "coffee station" },
  conference: { firstHour: 1, perHour: 0.3, station: "coffee station" },
  workshop: { firstHour: 1, perHour: 0.3, station: "coffee station" },
};

/** Drinks one bartender (or barista) makes per minute. */
export const POURS_PER_MINUTE = 1;
/** Share of the usual drink rate during each kind of block: seated program slows the bar, table service replaces it at meals. */
export const BAR_FACTOR: Record<string, number> = { guests: 1, program: 0.25, meal: 0, setup: 0, wrap: 0.25, kids: 0, weather: 0 };
/** A bar line longer than this many minutes is a visible problem; above the blocker value guests give up and the mood drops. */
export const BAR_WAIT_WARN = 10;
export const BAR_WAIT_BLOCK = 15;

/** Event types that check guests in at a desk (badge, list or ticket). The rest are greeted informally. */
export const CHECKIN_TYPES = new Set<EventType>(["conference", "workshop", "meetup", "corporate"]);
/** Guests one check-in station handles per minute (about 30 seconds each). */
export const CHECKIN_PER_MINUTE = 2;
export const CHECKIN_WAIT_WARN = 5;
export const CHECKIN_WAIT_BLOCK = 10;
/** Below this guest count a desk is not worth it. */
export const CHECKIN_MIN_GUESTS = 30;

/** How food is served by event type. */
export const SERVICE: Record<EventType, Staffing["service"]> = {
  wedding: "plated",
  corporate: "plated",
  birthday: "buffet",
  graduation: "buffet",
  babyShower: "buffet",
  conference: "buffet",
  workshop: "buffet",
  meetup: "grab",
};
/** Plated: plates one server delivers per minute (three plates a trip, two minutes a trip), courses, minutes to eat a course. */
export const PLATES_PER_SERVER_MINUTE = 1.5;
export const PLATED_COURSES = 3;
export const PLATED_EAT_MINUTES = 20;
/** Guests a double-sided buffet line serves per minute, and minutes to eat after the last plate. */
export const BUFFET_PER_LINE_MINUTE = 5;
export const BUFFET_EAT_MINUTES = 25;
/** Grab-and-go (pizza, sandwiches): guests per line per minute, eaten while mingling. */
export const GRAB_PER_LINE_MINUTE = 8;
export const GRAB_EAT_MINUTES = 0;
/** Recommended ratios a planner books against. */
export const GUESTS_PER_SERVER: Record<Staffing["service"], number> = { plated: 10, buffet: 20, grab: 40 };
export const GUESTS_PER_BARTENDER = 50;

/** Blocks with speeches or ceremony overrun; this is the typical overrun as a share of the slot. */
export const OVERRUN_PATTERN = /ceremony|speech|toast|remark|keynote|panel|award|slideshow|gift|announce|welcome|q&a/i;
export const OVERRUN_SHARE = 0.15;
export const OVERRUN_MIN = 5;
/** Venue overtime is charged at this multiple of the hourly venue rate. */
export const OVERTIME_MULTIPLIER = 1.5;

/** Day-of staff rates in USD per hour (agency billing, not take-home wage). */
export const STAFF_RATE_USD = { bartender: 35, checkin: 22 };

/** Guest arrival profile: share arriving before doors, during the arrival slot, and late. */
export const ARRIVAL = { early: 0.1, onTime: 0.75, late: 0.15, earlyMinutes: 10, lateMinutes: 15 };
/** Share of guests who leave during the last hour of the program; the rest leave at wrap-up. */
export const EARLY_LEAVERS = 0.4;

export const NORMS: Norm[] = [
  {
    label: "Drinks per guest",
    value: "2 in the first hour, then 1 an hour (daytime coffee: 1, then 0.3)",
    source: "Standard caterer and liquor-calculator rule for open bars",
  },
  { label: "Bartender speed", value: "about 60 drinks an hour", source: "Bar staffing guidance for mixed drinks, beer and wine" },
  { label: "Bartenders", value: "1 per 50 guests", source: "Common caterer staffing ratio for a full bar" },
  {
    label: "Check-in",
    value: "about 30 seconds a guest per station",
    source: "Registration desk planning; Eventist on single understaffed entry points causing hour-long lines",
  },
  { label: "Plated service", value: "1 server per 10 guests, 3 courses, 20 minutes to eat a course", source: "Caterer staffing ratio for plated dinners" },
  { label: "Buffet", value: "1 server per 20 guests, a double-sided line serves about 5 guests a minute", source: "Caterer staffing ratio for buffets" },
  { label: "Speeches and ceremonies", value: "run about 15% over, at least 5 minutes", source: "Run-of-show buffer practice for live program" },
  {
    label: "Venue overtime",
    value: "1.5x the hourly venue rate",
    source: "Venue and vendor contracts bill overtime per hour past the agreed end (Here Comes the Guide, Qondor)",
  },
  {
    label: "Service charge and tax",
    value: "about 20% on top of food and venue quotes",
    source: "Here Comes the Guide: 15–25% service charge plus 5–8% sales tax",
  },
];
