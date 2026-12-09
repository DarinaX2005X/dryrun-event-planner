import { CURRENCIES, EVENT_TYPES, type Currency, type EventInputDraft, type EventType } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { addDays, daysBetween, formatDay } from "@/lib/tools/dates";

/** What the person types, kept as text so nothing they wrote is lost on an error. */
export interface BriefForm {
  eventType: EventType | "";
  title: string;
  date: string;
  startTime: string;
  budget: string;
  currency: Currency;
  guests: string;
  city: string;
  notes: string;
  dietary: boolean;
  accessibility: boolean;
  kids: boolean;
  outdoor: boolean;
}

export type FieldKey = "eventType" | "title" | "date" | "startTime" | "budget" | "guests" | "city" | "notes" | "currency";
export type FieldErrors = Partial<Record<FieldKey, string>>;

export const EVENT_LABEL: Record<EventType, string> = {
  wedding: "Wedding",
  birthday: "Birthday",
  conference: "Conference",
  corporate: "Team offsite",
  meetup: "Meetup",
  workshop: "Workshop",
  babyShower: "Baby shower",
  graduation: "Graduation",
};

export const CURRENCY_LABEL: Record<Currency, string> = {
  USD: "US dollar",
  EUR: "Euro",
  GBP: "Pound sterling",
  INR: "Indian rupee",
  JPY: "Japanese yen",
  AUD: "Australian dollar",
  CAD: "Canadian dollar",
  SGD: "Singapore dollar",
  AED: "UAE dirham",
  KZT: "Kazakh tenge",
};

export function formFromDraft(d: EventInputDraft): BriefForm {
  return {
    eventType: d.eventType,
    title: d.title ?? "",
    date: d.date,
    startTime: d.startTime,
    budget: String(d.budget),
    currency: d.currency,
    guests: String(d.guests),
    city: d.city ?? "",
    notes: d.notes ?? "",
    dietary: !!d.constraints?.dietary,
    accessibility: !!d.constraints?.accessibility,
    kids: !!d.constraints?.kids,
    outdoor: !!d.constraints?.outdoor,
  };
}

export function sampleForm(id: string | undefined, today: string): { id: string; form: BriefForm } {
  const sample = SAMPLES.find((s) => s.id === id) ?? SAMPLES[0];
  return { id: sample.id, form: formFromDraft(sample.build(today)) };
}

/** Reads a stored draft back, accepting only the shape this screen writes. */
export function parseStoredForm(raw: string | null): BriefForm | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BriefForm>;
    if (typeof v !== "object" || v === null) return null;
    const str = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");
    const type = EVENT_TYPES.includes(v.eventType as EventType) ? (v.eventType as EventType) : "";
    const currency = CURRENCIES.includes(v.currency as Currency) ? (v.currency as Currency) : "USD";
    return {
      eventType: type,
      title: str(v.title, 160),
      date: str(v.date, 10),
      startTime: str(v.startTime, 5),
      budget: str(v.budget, 12),
      currency,
      guests: str(v.guests, 8),
      city: str(v.city, 120),
      notes: str(v.notes, 800),
      dietary: v.dietary === true,
      accessibility: v.accessibility === true,
      kids: v.kids === true,
      outdoor: v.outdoor === true,
    };
  } catch {
    return null;
  }
}

const WHOLE = /^\d+$/;

/** The picked date said the way the rest of the product writes dates, with how far off it is: "Wed 20 Jan 2027, in 42 days". */
export function dayInWords(date: string, today: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const left = daysBetween(today, date);
  if (Number.isNaN(left)) return undefined;
  const day = formatDay(date);
  if (left < 1) return day;
  return `${day}, ${left === 1 ? "tomorrow" : `in ${left} days`}`;
}

/** Reads a typed time the way people type it ("1830", "9.30", "9") as HH:MM; anything else is left for the check to explain. */
export function tidyTime(raw: string): string {
  const t = raw.trim().replace(/[.\sh]/i, ":");
  const parts = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!parts) return raw;
  const h = Number(parts[1]);
  const m = parts[2] === undefined ? 0 : Number(parts[2]);
  if (h > 23 || m > 59) return raw;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Checks the brief the way the planner will, and says what to change in plain words. */
export function validateBrief(f: BriefForm, today: string): { errors: FieldErrors; draft?: EventInputDraft } {
  const errors: FieldErrors = {};
  if (!f.eventType) errors.eventType = "Pick what kind of event this is.";

  if (!f.date) errors.date = "Pick the day of the event.";
  else {
    const left = daysBetween(today, f.date);
    if (Number.isNaN(left)) errors.date = "Use a real date.";
    else if (left < 0) errors.date = "This date has already passed. Pick a day from tomorrow on.";
    else if (left === 0) errors.date = "The event is today, so there is nothing left to plan ahead. Pick a day from tomorrow on.";
    else if (left > 3 * 365) errors.date = `Pick a date before ${addDays(today, 3 * 365)}. Prices and venues are not known that far ahead.`;
  }

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.startTime)) errors.startTime = "Use a time like 18:30.";

  const budgetText = f.budget.replace(/[\s,]/g, "");
  if (!budgetText) errors.budget = "Enter how much you can spend in total.";
  else if (!WHOLE.test(budgetText)) errors.budget = "Use a whole number without symbols, like 18000.";
  else if (Number(budgetText) === 0) errors.budget = "A budget of 0 cannot pay for a venue or food. Enter what you can really spend.";
  else if (Number(budgetText) < 100) errors.budget = "That is too little to plan with. Enter at least 100.";
  else if (Number(budgetText) > 50_000_000) errors.budget = "Dry Run plans budgets up to 50,000,000.";

  const guestsText = f.guests.replace(/[\s,]/g, "");
  if (!guestsText) errors.guests = "Enter how many people are coming, you included.";
  else if (!WHOLE.test(guestsText)) errors.guests = "Use a whole number, like 80.";
  else if (Number(guestsText) < 2) errors.guests = "An event needs at least 2 people.";
  else if (Number(guestsText) > 5000)
    errors.guests = "Dry Run plans events of up to 5,000 guests. A crowd this size needs a production company, or split it into several events.";

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    draft: {
      eventType: f.eventType as EventType,
      title: f.title,
      date: f.date,
      startTime: f.startTime,
      budget: Number(budgetText),
      currency: f.currency,
      guests: Number(guestsText),
      city: f.city,
      notes: f.notes,
      constraints: { dietary: f.dietary, accessibility: f.accessibility, kids: f.kids, outdoor: f.outdoor },
    },
  };
}

/** Maps the server's field paths ("input.date") onto the form. */
export function serverErrors(fields: Record<string, string>): FieldErrors {
  const out: FieldErrors = {};
  for (const [path, message] of Object.entries(fields)) {
    const key = path.replace(/^input\./, "").split(".")[0] as FieldKey;
    if (["eventType", "title", "date", "startTime", "budget", "guests", "city", "notes", "currency"].includes(key)) out[key] = message;
  }
  return out;
}
