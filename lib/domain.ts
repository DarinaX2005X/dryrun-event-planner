import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Event brief (user input)                                            */
/* ------------------------------------------------------------------ */

export const EVENT_TYPES = ["wedding", "birthday", "conference", "corporate", "meetup", "workshop", "babyShower", "graduation"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD", "SGD", "AED", "KZT"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const BUDGET_CATEGORIES = [
  "venue",
  "catering",
  "decor",
  "entertainment",
  "photo",
  "av",
  "staffing",
  "attire",
  "stationery",
  "transport",
  "favors",
  "kids",
  "accessibility",
  "weather",
  "contingency",
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const isRealDate = (s: string) => {
  if (!ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** Trim, collapse whitespace and strip control characters from free text. */
const cleanText = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) =>
      s
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max),
    );

export const ConstraintsSchema = z
  .object({
    dietary: z.boolean().default(false),
    accessibility: z.boolean().default(false),
    kids: z.boolean().default(false),
    outdoor: z.boolean().default(false),
  })
  .strict();
export type Constraints = z.infer<typeof ConstraintsSchema>;

export const EventInputSchema = z
  .object({
    eventType: z.enum(EVENT_TYPES),
    title: cleanText(80).optional().default(""),
    date: z.string().refine(isRealDate, "Use a real date in YYYY-MM-DD format"),
    startTime: z.string().regex(HHMM, "Use 24-hour time like 18:30"),
    budget: z.number().int("Use a whole number").min(100, "Budget must be at least 100").max(50_000_000),
    currency: z.enum(CURRENCIES),
    guests: z.number().int("Use a whole number").min(2, "At least 2 guests").max(5000, "Up to 5,000 guests"),
    city: cleanText(60).optional().default(""),
    notes: cleanText(400).optional().default(""),
    constraints: ConstraintsSchema.default({ dietary: false, accessibility: false, kids: false, outdoor: false }),
    /** Set by curveballs: a vendor category that just cancelled. */
    cancelledVendor: z.enum(BUDGET_CATEGORIES).optional(),
    /** Set when the user accepts a thin budget instead of changing it. */
    acceptLeanBudget: z.boolean().optional(),
    /** Set when the user keeps a date that is closer than the venue or caterer usually needs. */
    acceptShortNotice: z.boolean().optional(),
  })
  .strict();
export type EventInput = z.infer<typeof EventInputSchema>;
export type EventInputDraft = z.input<typeof EventInputSchema>;

/* ------------------------------------------------------------------ */
/* Plan artefacts                                                      */
/* ------------------------------------------------------------------ */

export type AgentName = "mastermind" | "workhorse" | "devil";
export type ItemId = "budget" | "schedule" | "checklist";
export const ITEM_IDS: readonly ItemId[] = ["budget", "schedule", "checklist"];

export interface Why {
  agent: AgentName;
  reason: string;
}

export interface BudgetLine {
  category: BudgetCategory;
  label: string;
  amount: number;
  note: string;
  why: Why;
}

export interface ScheduleBlock {
  id: string;
  start: string; // HH:MM, minutes may exceed 24h as "24:30" never: we keep within one day
  end: string;
  title: string;
  owner: string;
  note: string;
  kind: "setup" | "guests" | "meal" | "program" | "wrap" | "kids" | "weather";
  why: Why;
}

export interface ChecklistTask {
  id: string;
  title: string;
  due: string; // YYYY-MM-DD
  owner: string;
  category: BudgetCategory | "general" | "dietary";
  leadDays: number;
  rush: boolean;
  why: Why;
}

export interface BudgetDraft {
  kind: "budget";
  total: number;
  lines: BudgetLine[];
}
export interface ScheduleDraft {
  kind: "schedule";
  blocks: ScheduleBlock[];
  /** Who works the day. Missing on drafts that never went through the day run; the simulator then assumes the venue's basic package. */
  staffing?: Staffing;
  /** Day-of logistics beyond staff (toilets, coats, parking, plan B, crew meals). Missing on drafts that never went through the day run. */
  logistics?: DayLogistics;
}

/** What the day relies on besides staff. Counts are whole units; 0 means "not arranged" or "not needed here". */
export interface DayLogistics {
  /** Rented toilet units (outdoor sites); 0 when the venue's own restrooms are used. */
  toilets: number;
  /** Of those, wheelchair-accessible units. */
  accessibleToilets: number;
  /** Coat-check attendants. */
  coatCheck: number;
  /** Parking spaces or shuttle seats arranged for guests who drive. */
  parking: number;
  /** Rain plan for outdoor events. */
  planB: "none" | "tent" | "indoor";
  /** Hot meals for crew and vendors on a long shift. */
  crewMeals: number;
  /** Crew shifts: 2 when the day is longer than one vendor shift and the crew is split. */
  crewShifts: number;
  /** Plates for guests with dietary needs (vegetarian, allergen-free). */
  specialMeals: number;
  /** Adults running the kids' corner. */
  kidsHosts: number;
  why: Why;
}

/** Day-of staff the run of show relies on. Counts are whole people. */
export interface Staffing {
  /** Bartenders (or baristas at a coffee station for daytime events). */
  bartenders: number;
  /** Check-in / registration stations, each with one person. 0 when guests are greeted informally. */
  checkin: number;
  /** Servers carrying plates (plated) or running and refilling the buffet. */
  servers: number;
  /** Double-sided buffet lines (buffet and grab service only). */
  buffetLines: number;
  service: "plated" | "buffet" | "grab";
  why: Why;
}
export interface ChecklistDraft {
  kind: "checklist";
  tasks: ChecklistTask[];
}
export type Draft = BudgetDraft | ScheduleDraft | ChecklistDraft;
export type DraftOf<K extends ItemId> = Extract<Draft, { kind: K }>;

/* ------------------------------------------------------------------ */
/* Mastermind task graph                                               */
/* ------------------------------------------------------------------ */

export type ItemState = "queued" | "in_progress" | "in_review" | "sent_back" | "approved" | "escalated" | "unchanged";

export interface WorkItem {
  id: ItemId;
  title: string;
  owner: AgentName;
  /** Which Workhorse executor runs this item: the language model or the deterministic tools. */
  executor: "llm" | "tools";
  tool: string;
  inputs: string[];
  dependsOn: ItemId[];
  acceptance: string[];
  instructions: string;
  state: ItemState;
}

export interface Decision {
  id: string;
  topic: string;
  text: string;
}

export interface Brief {
  summary: string;
  /** Set when re-planning after a curveball or a decision. */
  change?: string;
  roles: string[];
  decisions: Decision[];
  items: WorkItem[];
  /** Derived numbers every agent shares. */
  context: PlanContext;
}

export interface PlanContext {
  today: string;
  currency: Currency;
  daysLeft: number;
  pace: "comfortable" | "tight" | "rushed" | "last-minute";
  perGuest: number;
  perGuestUsd: number;
  budgetTier: "lean" | "standard" | "generous";
  essentialPerGuest: number;
  /** True when food and a venue fit in the budget with room left for contingency and the rest. */
  essentialsFit: boolean;
  cateringBand: { min: number; typical: number; max: number };
  venueMinPerGuest: number;
}

/* ------------------------------------------------------------------ */
/* Devil's Advocate verdicts                                           */
/* ------------------------------------------------------------------ */

export type Severity = "blocker" | "warning";

export interface Issue {
  checkId: string;
  itemId: ItemId;
  severity: Severity;
  title: string;
  evidence: string;
  fix: string;
  source: "rules" | "llm";
}

export interface Verdict {
  itemId: ItemId;
  round: number;
  outcome: "approved" | "sent_back" | "escalated";
  issues: Issue[];
}

export interface DecisionOption {
  label: string;
  patch: Partial<Pick<EventInput, "budget" | "guests" | "date" | "acceptLeanBudget" | "acceptShortNotice">>;
}

export interface Escalation {
  itemId: ItemId;
  question: string;
  detail: string;
  options: DecisionOption[];
}

/* ------------------------------------------------------------------ */
/* Trace + result                                                      */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Run the day: minute-by-minute simulation of the event day           */
/* ------------------------------------------------------------------ */

/** One 5-minute frame of the simulated day. Counts are people unless said otherwise. */
export interface DaySlice {
  /** HH:MM at the start of the frame. */
  at: string;
  /** Title of the main-sequence block running at this time (as it actually runs, after slips). */
  activity: string;
  blockId?: string;
  arrived: number;
  left: number;
  onSite: number;
  /** Drink orders waiting at the bar at this moment. */
  barQueue: number;
  /** Minutes a guest joining the bar line now would wait. */
  barWait: number;
  /** People waiting at check-in. */
  checkinQueue: number;
  /** Minutes a guest arriving now waits to get in. */
  checkinWait: number;
}

/** A block as planned and as it actually ran in the simulation. */
export interface DayBlockRun {
  id: string;
  title: string;
  kind: ScheduleBlock["kind"];
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
  /** Minutes this block ended later than planned (0 when on time). */
  slip: number;
  /** Why it slipped, in words, when it did. */
  cause?: string;
  /** Time this block adds by itself (overrun, slow meal, door line), as opposed to being pushed by an earlier block. */
  rootCause?: string;
}

export type DayIncidentKind =
  | "bar"
  | "checkin"
  | "meal"
  | "slip"
  | "overtime"
  | "staffCost"
  | "toilets"
  | "coatCheck"
  | "parking"
  | "setup"
  | "curfew"
  | "crew"
  | "weather"
  | "accessibility"
  | "kids"
  | "dietary";

/** One check the day run applied: what was checked, against which norm, and whether it holds. Only checks that apply to this event are listed. */
export interface DayCheck {
  id: DayIncidentKind;
  /** Short name, e.g. "Bar line". */
  label: string;
  status: "ok" | "warning" | "blocker";
  /** Why it holds or breaks, with the numbers. */
  detail: string;
  /** The norm used and where it comes from ("Rule of thumb" when no published source). */
  norm: string;
  source: string;
}

/** A moment where the day breaks, with the numbers behind it. */
export interface DayIncident {
  id: string;
  kind: DayIncidentKind;
  /** HH:MM when it happens (peak moment). */
  at: string;
  severity: Severity;
  title: string;
  evidence: string;
  fix: string;
}

export interface DayMetrics {
  peakOnSite: number;
  peakBarWait: number;
  peakBarWaitAt: string;
  peakCheckinWait: number;
  peakCheckinWaitAt: string;
  /** Minutes the meal really needs with this staffing, and minutes the schedule gives it. */
  mealNeeded: number;
  mealPlanned: number;
  /** When the venue must be empty (planned end of wrap-up) and when it really empties. */
  plannedFinish: string;
  actualFinish: string;
  overtimeMinutes: number;
  /** Venue overtime charge in the plan currency (0 when on time). */
  overtimeCost: number;
  /** Cost of the day-of staff the run uses (bartenders + check-in), plan currency. */
  staffCost: number;
}

export interface DayRun {
  /** 1 = first run on the approved plan; each fix adds one. */
  round: number;
  staffing: Staffing;
  logistics: DayLogistics;
  /** Every check that applied to this event, passing or not, so the screen can show why the day holds. */
  checks: DayCheck[];
  slices: DaySlice[];
  blocks: DayBlockRun[];
  metrics: DayMetrics;
  incidents: DayIncident[];
  /** Norms the run used, each with where it comes from, so "Why?" can answer for the simulator too. */
  norms: { label: string; value: string; source: string }[];
}

export interface DayVerdict {
  round: number;
  outcome: "approved" | "sent_back" | "escalated";
  issues: Issue[];
}

export type TraceEvent =
  | { t: "mode"; mode: "live" | "offline"; model?: string }
  | { t: "dayrun"; run: DayRun }
  | { t: "dayverdict"; verdict: DayVerdict }
  | { t: "brief"; brief: Brief }
  | { t: "item"; id: ItemId; state: ItemState; round: number }
  | { t: "log"; agent: AgentName; round: number; itemId?: ItemId; text: string; tool?: string }
  | { t: "draft"; itemId: ItemId; round: number; draft: Draft }
  | { t: "verdict"; verdict: Verdict }
  | { t: "escalation"; escalation: Escalation }
  | { t: "result"; result: PlanResult }
  | { t: "error"; message: string };

export interface PlanResult {
  input: EventInput;
  mode: "live" | "offline";
  model?: string;
  brief: Brief;
  budget: BudgetDraft;
  schedule: ScheduleDraft;
  checklist: ChecklistDraft;
  /** First drafts, kept so the UI can show what Devil's Advocate changed. */
  firstDrafts: { budget?: BudgetDraft; schedule?: ScheduleDraft; checklist?: ChecklistDraft };
  verdicts: Verdict[];
  openIssues: Issue[];
  escalations: Escalation[];
  rounds: number;
  health: number;
  changeNote?: string;
  /** Run the day: the first simulation on the approved plan and the last one after fixes. */
  dayRun: { first: DayRun; final: DayRun; verdicts: DayVerdict[] };
}
