import { describe, expect, it } from "vitest";
import { EventInputSchema } from "@/lib/domain";
import { PlanRequestSchema, resolveToday, validateDates } from "@/lib/request";
import { TODAY, brief } from "../support/fixtures";

const valid = { eventType: "wedding", date: "2027-01-20", startTime: "16:00", budget: 20000, currency: "USD", guests: 120 };

describe("event brief schema", () => {
  it("accepts a minimal brief and fills defaults", () => {
    const b = EventInputSchema.parse(valid);
    expect(b.constraints).toEqual({ dietary: false, accessibility: false, kids: false, outdoor: false });
    expect(b.notes).toBe("");
  });
  it.each([
    ["impossible date", { date: "2027-02-30" }],
    ["bad time", { startTime: "25:00" }],
    ["tiny budget", { budget: 5 }],
    ["fractional guests", { guests: 10.5 }],
    ["unknown type", { eventType: "rave" }],
    ["unknown currency", { currency: "BTC" }],
  ])("rejects %s", (_, patch) => {
    expect(EventInputSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
  it("rejects unknown keys", () => {
    expect(EventInputSchema.safeParse({ ...valid, admin: true }).success).toBe(false);
  });
  it("strips control characters and trims free text to its limit", () => {
    const b = EventInputSchema.parse({ ...valid, notes: "a\u0000b\u0007  c\n\n d" + "x".repeat(600) });
    expect(b.notes.startsWith("ab c d")).toBe(true);
    expect(b.notes.length).toBe(400);
  });
});

describe("plan request", () => {
  it("needs the previous plan for a curveball", () => {
    expect(PlanRequestSchema.safeParse({ input: valid, curveball: { kind: "rain" } }).success).toBe(false);
  });
  it("rejects out-of-range curveballs", () => {
    expect(PlanRequestSchema.safeParse({ input: valid, curveball: { kind: "budgetCut", percent: 95 } }).success).toBe(false);
  });
  it("uses the browser's day only within one day of the server", () => {
    expect(resolveToday("2026-12-10", TODAY)).toBe("2026-12-10");
    expect(resolveToday("2030-01-01", TODAY)).toBe(TODAY);
    expect(resolveToday(undefined, TODAY)).toBe(TODAY);
  });
  it("refuses events today, in the past or too far ahead", () => {
    expect(validateDates(brief({ date: TODAY }), TODAY)).toMatch(/tomorrow/);
    expect(validateDates(brief({ date: "2026-01-01" }), TODAY)).toMatch(/tomorrow/);
    expect(validateDates(brief({ date: "2031-01-01" }), TODAY)).toMatch(/before/);
    expect(validateDates(brief(), TODAY)).toBeNull();
  });
});
