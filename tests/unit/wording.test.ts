import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { draftBudget } from "@/lib/agents/workhorse";
import { buildContext, money } from "@/lib/context";
import { EventInputSchema } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { budgetStep } from "@/lib/tools/allocator";
import { inSentence, monthName, plural } from "@/lib/text";
import { TODAY, brief } from "../support/fixtures";

describe("money", () => {
  it("uses the currency symbol and drops cents from whole amounts", () => {
    expect(money(60000, "INR")).toBe("₹60,000");
    expect(money(4400, "USD")).toBe("$4,400");
    expect(money(800.0000001, "INR")).toBe("₹800");
  });
  it("keeps cents only for a small amount that has them", () => {
    expect(money(12.5, "USD")).toBe("$12.50");
    expect(money(1234.5, "USD")).toBe("$1,235");
  });
});

describe("words", () => {
  it("counts in the singular and the plural", () => {
    expect(plural(1, "blocker")).toBe("1 blocker");
    expect(plural(0, "risk")).toBe("0 risks");
    expect(plural(2, "check-in station")).toBe("2 check-in stations");
  });
  it("lowers a title in a sentence but keeps its acronyms", () => {
    expect(inSentence("Welcome toast")).toBe("welcome toast");
    expect(inSentence("Q&A")).toBe("Q&A");
    expect(inSentence("DJ set")).toBe("DJ set");
  });
  it("names the month in words", () => {
    expect(monthName("2027-01-20")).toBe("January");
    expect(monthName("2026-12-09")).toBe("December");
  });
});

describe("budget lines on round sums", () => {
  it("steps by the order of the budget", () => {
    expect(budgetStep(60000)).toBe(100);
    expect(budgetStep(4000)).toBe(10);
    expect(budgetStep(600)).toBe(1);
  });

  it("puts every line except contingency on the step and still adds up exactly", () => {
    for (const [budget, currency] of [
      [60000, "INR"],
      [24000, "USD"],
      [18700, "EUR"],
      [4300, "GBP"],
    ] as const) {
      for (const mode of ["first", "revise", "tradeoff"] as const) {
        const input = brief({ eventType: "wedding", guests: 80, budget, currency, date: "2027-03-20" });
        const lines = draftBudget(input, { context: buildContext(input, TODAY) }, mode).lines;
        const step = budgetStep(budget);
        expect(
          lines.reduce((s, l) => s + l.amount, 0),
          `${budget} ${mode}`,
        ).toBe(budget);
        for (const l of lines) if (l.category !== "contingency") expect(l.amount % step, `${l.category} ${budget} ${mode}`).toBe(0);
      }
    }
  });

  it("keeps the protected floors when it rounds", async () => {
    const input = brief({ eventType: "birthday", budget: 60000, currency: "INR", guests: 25, date: "2026-12-18" });
    const { result } = await runToResult(input, { today: TODAY });
    const lines = result.budget.lines;
    const food = lines.find((l) => l.category === "catering")!;
    expect(food.amount).toBeGreaterThanOrEqual(Math.ceil(buildContext(input, TODAY).cateringBand.min * input.guests));
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(60000);
  });

  it("shows no sample amount as a one-unit rounding artefact", async () => {
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result } = await runToResult(input, { today: TODAY });
      const step = budgetStep(input.budget);
      for (const l of result.budget.lines) if (l.category !== "contingency") expect(l.amount % step, `${s.id} ${l.category}`).toBe(0);
    }
  });
});

describe("engine sentences read like prose", () => {
  it("never writes the machine forms the review found", async () => {
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result, trace } = await runToResult(input, { today: TODAY });
      const text = JSON.stringify([result, trace]);
      expect(text, s.id).not.toMatch(/blocker\(s\)|risk\(s\)|cold-season|\bINR \d|\bUSD \d|\bEUR \d|\d\.00\b/);
    }
  });
});
