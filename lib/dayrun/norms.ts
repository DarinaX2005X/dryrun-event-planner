import type { EventType, Staffing } from "../domain";
import { money } from "../context";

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

/** Guests per barista at a daytime coffee station (drinks are simpler and slower to be asked for). */
export const GUESTS_PER_BARISTA = 100;
/** One double-sided buffet line per this many guests, before checking that the meal fits its slot. */
export const GUESTS_PER_BUFFET_LINE = 100;
export const GUESTS_PER_GRAB_LINE = 150;
/** Check-in stations the planner books per this many guests. */
export const GUESTS_PER_CHECKIN = 150;

/** Toilets on a site with no building: units per 50 guests for every 4 hours, plus a fifth more when alcohol is served. */
export const GUESTS_PER_TOILET = 50;
export const TOILET_HOURS = 4;
export const TOILET_ALCOHOL_FACTOR = 1.2;
/** Accessible units: at least 5% of clustered portable units, and at least one. */
export const ACCESSIBLE_TOILET_SHARE = 0.05;

/** Coat check: months when guests wear coats, share who check one, coats one attendant handles a minute, wait limits. */
export const COAT_MONTHS = new Set([11, 12, 1, 2, 3]);
export const COAT_MIN_GUESTS = 60;
/** Events formal enough for a staffed coat check; the rest use a self-serve rack. */
export const COAT_TYPES = new Set<EventType>(["wedding", "corporate", "conference", "graduation"]);
/** Below this many guests the host or a friend pours; bar staff is paid from this size up. */
export const SELF_SERVE_MAX_GUESTS = 30;
export const COAT_SHARE = 0.8;
export const COATS_PER_MINUTE = 1.5;
export const GUESTS_PER_COAT_ATTENDANT = 75;
export const COAT_WAIT_WARN = 5;
export const COAT_WAIT_BLOCK = 10;

/** Parking: from this many guests the planner arranges parking or a shuttle; guests per car. */
export const PARKING_MIN_GUESTS = 100;
export const GUESTS_PER_CAR = 2.5;

/** Setup before doors: base minutes, minutes per guest, ceiling, and extra for a site with no building. */
export const SETUP_BASE = 45;
export const SETUP_PER_GUEST = 0.5;
export const SETUP_MAX = 180;
export const SETUP_OUTDOOR_EXTRA = 60;
/** Earliest crew call most venues and vendors accept on the event day. */
export const EARLIEST_CREW_CALL = 6 * 60;

/** Quiet hours for amplified sound outdoors. */
export const QUIET_HOURS_FROM = 22 * 60;

/** A crew working longer than this many hours needs a break and a meal; longer than the shift limit, a second shift. */
export const CREW_BREAK_HOURS = 6;
export const CREW_SHIFT_HOURS = 10;

/** Share of guests with a dietary need when the brief says there are some. */
export const DIETARY_SHARE = 0.1;
/** Kids: share of guests when the brief says kids come, and kids per adult host. */
export const KIDS_SHARE = 0.15;
export const KIDS_PER_HOST = 8;

const RULE = "Rule of thumb (no published source)";

/** Every norm the day run can apply, keyed by the check that uses it. A run lists only the ones its checks used. */
export const NORMS: Record<string, Norm[]> = {
  bar: [
    {
      label: "Drinks per guest",
      value: "2 in the first hour, then 1 an hour (daytime coffee: 1, then 0.3)",
      source: "Standard caterer and liquor-calculator rule for open bars",
    },
    { label: "Bartender speed", value: "about 60 drinks an hour", source: "Bar staffing guidance for mixed drinks, beer and wine" },
    {
      label: "Bartenders",
      value: "1 per 50 guests (coffee station: 1 barista per 100)",
      source: "Common caterer staffing ratio for a full bar; barista ratio is a rule of thumb",
    },
  ],
  checkin: [
    {
      label: "Check-in",
      value: "about 30 seconds a guest per station; stations sized for 75% of guests arriving within the arrival slot",
      source: "Registration desk planning; Eventist on single understaffed entry points causing hour-long lines",
    },
  ],
  meal: [
    { label: "Plated service", value: "1 server per 10 guests, 3 courses, 20 minutes to eat a course", source: "Caterer staffing ratio for plated dinners" },
    {
      label: "Buffet",
      value: "1 server per 20 guests, a double-sided line serves about 5 guests a minute, 1 line per 100 guests to start",
      source: "Caterer staffing ratio for buffets; line speed and lines per guest are rules of thumb",
    },
  ],
  overtime: [
    { label: "Speeches and ceremonies", value: "run about 15% over, at least 5 minutes", source: "Run-of-show buffer practice for live program" },
    {
      label: "Venue overtime",
      value: "1.5x the hourly venue rate",
      source: "Venue and vendor contracts bill overtime per hour past the agreed end (Here Comes the Guide, Qondor)",
    },
  ],
  staffCost: [
    {
      label: "Day-of staff rates",
      value: `bartender ${money(STAFF_RATE_USD.bartender, "USD")} an hour, check-in or coat check ${money(STAFF_RATE_USD.checkin, "USD")} an hour (agency billing)`,
      source: RULE,
    },
  ],
  toilets: [
    { label: "Toilets on an open site", value: "1 unit per 50 guests for every 4 hours, 20% more with alcohol", source: RULE },
    {
      label: "Accessible units",
      value: "at least 5% of clustered portable units, minimum 1",
      source: "2010 ADA Standards for Accessible Design, 213.2",
    },
  ],
  coatCheck: [{ label: "Coat check", value: "80% of guests check a coat in cold months, about 40 seconds a coat, 1 attendant per 75 guests", source: RULE }],
  parking: [{ label: "Parking", value: "1 car per 2.5 guests from 100 guests up", source: RULE }],
  setup: [
    {
      label: "Setup before doors",
      value: "45 minutes plus 30 seconds a guest, up to 3 hours; an hour more on a site with no building; crew call no earlier than 06:00",
      source: RULE,
    },
  ],
  curfew: [
    {
      label: "Quiet hours",
      value: "amplified sound outdoors ends by 22:00",
      source: "Rule of thumb: many local noise rules start at 22:00; check the city's own",
    },
  ],
  crew: [
    {
      label: "Crew breaks",
      value: "a break and a meal after 6 hours of work",
      source: "EU Working Time Directive 2003/88/EC, Article 4 (break when the working day is longer than 6 hours)",
    },
    {
      label: "Vendor shift",
      value: "contracts usually cover a 10–12 hour day; past it overtime applies",
      source: "Here Comes the Guide on vendor meals and overtime; r/weddingplanning vendor-meal threads",
    },
  ],
  weather: [
    {
      label: "Rain plan",
      value: "a tent or indoor space for every guest, decided before vendors unload",
      source: "Here Comes the Guide on outdoor Plan B costs",
    },
  ],
  accessibility: [
    {
      label: "Accessible units",
      value: "at least 5% of clustered portable units, minimum 1",
      source: "2010 ADA Standards for Accessible Design, 213.2",
    },
  ],
  kids: [{ label: "Kids' corner", value: "about 15% of guests are kids when kids come, 1 adult per 8 kids", source: RULE }],
  dietary: [
    {
      label: "Dietary plates",
      value: "about 10% of guests, with a vegetarian and an allergen-free main on every line",
      source: RULE,
    },
  ],
  fees: [
    {
      label: "Service charge and tax",
      value: "about 20% on top of food and venue quotes",
      source: "Here Comes the Guide: 15–25% service charge plus 5–8% sales tax",
    },
  ],
};
