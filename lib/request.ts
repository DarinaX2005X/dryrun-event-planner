import { z } from "zod";
import { BUDGET_CATEGORIES, EventInputSchema, type EventInput } from "./domain";
import { CurveballSchema } from "./curveballs";
import { addDays, daysBetween } from "./tools/dates";

const s = (max: number) => z.string().max(max);
const why = z.object({ agent: z.enum(["mastermind", "workhorse", "devil"]), reason: s(400) });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Shape check for a plan the browser sends back when it asks for a re-plan. */
export const PreviousPlanSchema = z.object({
  budget: z.object({
    kind: z.literal("budget"),
    total: z.number().int(),
    lines: z.array(z.object({ category: z.enum(BUDGET_CATEGORIES), label: s(60), amount: z.number().int().min(0), note: s(200), why })).max(20),
  }),
  schedule: z.object({
    kind: z.literal("schedule"),
    blocks: z
      .array(
        z.object({
          id: s(20),
          start: hhmm,
          end: hhmm,
          title: s(80),
          owner: s(60),
          note: s(200),
          kind: z.enum(["setup", "guests", "meal", "program", "wrap", "kids", "weather"]),
          why,
        }),
      )
      .max(24),
    staffing: z
      .object({
        bartenders: z.number().int().min(0).max(200),
        checkin: z.number().int().min(0).max(100),
        servers: z.number().int().min(0).max(1000),
        buffetLines: z.number().int().min(0).max(50),
        service: z.enum(["plated", "buffet", "grab"]),
        why,
      })
      .optional(),
  }),
  checklist: z.object({
    kind: z.literal("checklist"),
    tasks: z
      .array(
        z.object({
          id: s(20),
          title: s(120),
          due: day,
          owner: s(60),
          category: z.union([z.enum(BUDGET_CATEGORIES), z.literal("general"), z.literal("dietary")]),
          leadDays: z.number().int().min(0).max(1000),
          rush: z.boolean(),
          why,
        }),
      )
      .max(30),
  }),
});

export const PlanRequestSchema = z
  .object({
    input: EventInputSchema,
    /** The browser's calendar day, accepted only if it is within a day of the server's. */
    today: day.optional(),
    curveball: CurveballSchema.optional(),
    previous: PreviousPlanSchema.optional(),
  })
  .strict()
  .refine((r) => !r.curveball || r.previous, { message: "A change needs the previous plan", path: ["previous"] });

export type PlanRequest = z.infer<typeof PlanRequestSchema>;

/** Uses the browser's day when it is plausible, so time zones do not shift deadlines. */
export function resolveToday(clientToday: string | undefined, serverToday: string): string {
  if (clientToday && Math.abs(daysBetween(serverToday, clientToday)) <= 1) return clientToday;
  return serverToday;
}

/** Business rules that need today's date, on top of the schema. */
export function validateDates(input: EventInput, today: string): string | null {
  const left = daysBetween(today, input.date);
  if (left < 1) return "Pick a date from tomorrow on. The agents plan ahead, so the event cannot be today or in the past.";
  if (daysBetween(today, input.date) > 3 * 365) return `Pick a date before ${addDays(today, 3 * 365)}.`;
  return null;
}
