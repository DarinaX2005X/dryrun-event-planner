import { EventInputSchema, type EventInput, type EventInputDraft } from "@/lib/domain";

export const TODAY = "2026-12-09";

export function brief(overrides: Partial<EventInputDraft> = {}): EventInput {
  return EventInputSchema.parse({
    eventType: "wedding",
    date: "2027-01-20",
    startTime: "16:00",
    budget: 20000,
    currency: "USD",
    guests: 120,
    constraints: { dietary: false, accessibility: false, kids: false, outdoor: false },
    ...overrides,
  });
}
