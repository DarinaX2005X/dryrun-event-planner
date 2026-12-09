import { z } from "zod";
import type { EventInput } from "./domain";
import { CATEGORY_LABEL } from "./profiles";
import { addDays, daysBetween, formatDay } from "./tools/dates";
import type { Curveball } from "./agents/mastermind";
import { money } from "./context";

export const CurveballSchema: z.ZodType<Curveball> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("budgetCut"), percent: z.number().int().min(5).max(60) }).strict(),
  z.object({ kind: z.literal("addGuests"), count: z.number().int().min(1).max(1000) }).strict(),
  z.object({ kind: z.literal("rain") }).strict(),
  z.object({ kind: z.literal("dateEarlier"), days: z.number().int().min(1).max(365) }).strict(),
  z.object({ kind: z.literal("vendorCancel"), category: z.enum(["venue", "catering", "photo", "entertainment", "av"]) }).strict(),
  z
    .object({
      kind: z.literal("decision"),
      label: z.string().max(120),
      patch: z
        .object({
          budget: z.number().int().min(100).max(50_000_000).optional(),
          guests: z.number().int().min(2).max(5000).optional(),
          date: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          acceptLeanBudget: z.boolean().optional(),
          acceptShortNotice: z.boolean().optional(),
        })
        .strict(),
    })
    .strict(),
]);

/** The curveballs offered in the UI, in the order they appear. */
export const CURVEBALL_MENU: { label: string; ball: Curveball }[] = [
  { label: "Budget cut by 20%", ball: { kind: "budgetCut", percent: 20 } },
  { label: "15 more guests", ball: { kind: "addGuests", count: 15 } },
  { label: "Rain in the forecast", ball: { kind: "rain" } },
  { label: "Date moves 2 weeks earlier", ball: { kind: "dateEarlier", days: 14 } },
  { label: "Caterer cancels", ball: { kind: "vendorCancel", category: "catering" } },
];

/** Applies a change to the brief and says in plain words what happened. */
export function applyCurveball(input: EventInput, ball: Curveball, today: string): { input: EventInput; note: string } {
  const cur = input.currency;
  switch (ball.kind) {
    case "budgetCut": {
      const budget = Math.max(100, Math.round((input.budget * (100 - ball.percent)) / 100));
      return { input: { ...input, budget }, note: `Budget cut by ${ball.percent}%: ${money(input.budget, cur)} is now ${money(budget, cur)}.` };
    }
    case "addGuests": {
      const guests = Math.min(5000, input.guests + ball.count);
      return { input: { ...input, guests }, note: `${ball.count} more guests: ${input.guests} is now ${guests}.` };
    }
    case "rain":
      return {
        input: { ...input, constraints: { ...input.constraints, outdoor: true } },
        note: "Rain is forecast for the day, so the plan needs a tent or an indoor backup.",
      };
    case "dateEarlier": {
      const earliest = addDays(today, 1);
      let date = addDays(input.date, -ball.days);
      if (daysBetween(earliest, date) < 0) date = earliest;
      return { input: { ...input, date }, note: `The date moved from ${formatDay(input.date)} to ${formatDay(date)}.` };
    }
    case "vendorCancel":
      return {
        input: { ...input, cancelledVendor: ball.category },
        note: `The ${CATEGORY_LABEL[ball.category].toLowerCase()} vendor cancelled.`,
      };
    case "decision": {
      const next = { ...input, ...ball.patch };
      return { input: next, note: `You decided: ${ball.label}.` };
    }
  }
}
