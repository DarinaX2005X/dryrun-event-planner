import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Event brief (user input)                                            */
/* ------------------------------------------------------------------ */

export const EVENT_TYPES = [
  "wedding",
  "birthday",
  "conference",
  "corporate",
  "meetup",
  "workshop",
  "babyShower",
  "graduation",
] as const;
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
  patch: Partial<Pick<EventInput, "budget" | "guests" | "date" | "acceptLeanBudget">>;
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

export type TraceEvent =
  | { t: "mode"; mode: "live" | "offline"; model?: string }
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
}
