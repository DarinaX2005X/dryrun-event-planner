import { describe, expect, it } from "vitest";
import { checkBudget, checkChecklist, checkSchedule, healthScore } from "@/lib/checks";
import { buildContext } from "@/lib/context";
import type { BudgetDraft, ChecklistDraft, ScheduleDraft } from "@/lib/domain";
import { TODAY, brief } from "../support/fixtures";

const why = { agent: "workhorse" as const, reason: "" };
const line = (category: BudgetDraft["lines"][number]["category"], amount: number) => ({ category, label: category, amount, note: "", why });
const ids = (issues: { checkId: string }[]) => issues.map((i) => i.checkId);

describe("budget checks", () => {
  const input = brief({ budget: 10000, guests: 50, eventType: "birthday" });
  const ctx = buildContext(input, TODAY);

  it("passes a sound split", () => {
    const d: BudgetDraft = {
      kind: "budget",
      total: 10000,
      lines: [line("venue", 3000), line("catering", 4000), line("decor", 1400), line("contingency", 1600)],
    };
    const hundred = brief({ budget: 10000, guests: 100, eventType: "birthday" });
    expect(checkBudget(d, hundred, buildContext(hundred, TODAY))).toEqual([]);
  });
  it("warns when contingency cannot absorb service charge and tax on food and venue", () => {
    const d: BudgetDraft = {
      kind: "budget",
      total: 10000,
      lines: [line("venue", 3000), line("catering", 4500), line("decor", 1500), line("contingency", 1000)],
    };
    const hundred = brief({ budget: 10000, guests: 100, eventType: "birthday" });
    const fees = checkBudget(d, hundred, buildContext(hundred, TODAY)).find((i) => i.checkId === "budget.fees");
    expect(fees?.severity).toBe("warning");
    expect(fees?.evidence).toContain("USD 7,500");
    expect(fees?.evidence).toContain("USD 1,500");
  });
  it("catches lines that do not add up, with the gap as evidence", () => {
    const d: BudgetDraft = { kind: "budget", total: 10000, lines: [line("venue", 3000), line("catering", 4500), line("contingency", 1000)] };
    const issues = checkBudget(d, input, ctx);
    expect(ids(issues)).toContain("budget.sum");
    expect(issues.find((i) => i.checkId === "budget.sum")?.evidence).toContain("USD 1,500 is unassigned");
  });
  it("flags a category over its ceiling and missing contingency", () => {
    const d: BudgetDraft = { kind: "budget", total: 10000, lines: [line("venue", 5200), line("catering", 4800)] };
    expect(ids(checkBudget(d, input, ctx))).toEqual(expect.arrayContaining(["budget.cap", "budget.contingency"]));
  });
  it("flags food money per guest below the event-type floor", () => {
    const d: BudgetDraft = {
      kind: "budget",
      total: 10000,
      lines: [line("venue", 4000), line("catering", 500), line("decor", 2500), line("entertainment", 2000), line("contingency", 1000)],
    };
    const issue = checkBudget(d, input, ctx).find((i) => i.checkId === "budget.cateringFloor");
    expect(issue?.severity).toBe("blocker");
    expect(issue?.evidence).toContain("USD 10 per guest");
  });
  it("escalates a budget that cannot feed everyone, and downgrades it once the user accepts", () => {
    const poor = brief({ eventType: "meetup", budget: 600, guests: 80 });
    const d: BudgetDraft = { kind: "budget", total: 600, lines: [line("catering", 540), line("contingency", 60)] };
    expect(checkBudget(d, poor, buildContext(poor, TODAY)).find((i) => i.checkId === "budget.essentials")?.severity).toBe("blocker");
    const accepted = { ...poor, acceptLeanBudget: true };
    expect(checkBudget(d, accepted, buildContext(accepted, TODAY)).find((i) => i.checkId === "budget.essentials")?.severity).toBe("warning");
  });
  it("requires lines for constraints", () => {
    const outdoor = brief({
      budget: 10000,
      guests: 50,
      eventType: "birthday",
      constraints: { outdoor: true, kids: true, dietary: false, accessibility: false },
    });
    const d: BudgetDraft = { kind: "budget", total: 10000, lines: [line("venue", 3000), line("catering", 6000), line("contingency", 1000)] };
    expect(ids(checkBudget(d, outdoor, buildContext(outdoor, TODAY)))).toEqual(expect.arrayContaining(["budget.need.weather", "budget.need.kids"]));
  });
});

describe("schedule checks", () => {
  const input = brief({ constraints: { kids: true, outdoor: false, dietary: false, accessibility: false } });
  const ctx = buildContext(input, TODAY);
  const block = (id: string, start: string, end: string, kind: ScheduleDraft["blocks"][number]["kind"] = "program") => ({
    id,
    start,
    end,
    title: id,
    owner: "MC",
    note: "",
    kind,
    why,
  });

  it("finds overlaps with the minutes as evidence", () => {
    const d: ScheduleDraft = {
      kind: "schedule",
      blocks: [block("Drinks", "17:00", "18:30"), block("Dinner", "18:00", "19:30", "meal"), block("Kids", "18:00", "19:30", "kids")],
    };
    const overlap = checkSchedule(d, input, ctx, {}).find((i) => i.checkId === "schedule.overlap");
    expect(overlap?.evidence).toContain("30 minutes before it ends");
  });
  it("lets the kids' track run in parallel but requires it", () => {
    const ok: ScheduleDraft = {
      kind: "schedule",
      blocks: [block("Drinks", "17:00", "18:00"), block("Dinner", "18:00", "19:30", "meal"), block("Kids", "18:00", "19:30", "kids")],
    };
    expect(checkSchedule(ok, input, ctx, {})).toEqual([]);
    const missing: ScheduleDraft = { kind: "schedule", blocks: [block("Drinks", "17:00", "18:00"), block("Dinner", "18:00", "19:30", "meal")] };
    expect(ids(checkSchedule(missing, input, ctx, {}))).toContain("schedule.kids");
  });
  it("needs a meal when food is paid for", () => {
    const d: ScheduleDraft = { kind: "schedule", blocks: [block("Talks", "10:00", "12:00"), block("Kids", "10:00", "11:00", "kids")] };
    const snap = { budget: { kind: "budget" as const, total: 100, lines: [line("catering", 100)] } };
    expect(ids(checkSchedule(d, input, ctx, snap))).toContain("schedule.meal");
  });
});

describe("checklist checks", () => {
  const input = brief({ date: "2026-12-20", constraints: { dietary: true, kids: false, outdoor: false, accessibility: false } });
  const ctx = buildContext(input, TODAY);
  const task = (title: string, due: string, category: ChecklistDraft["tasks"][number]["category"] = "general", owner = "Host", leadDays = 5, rush = false) => ({
    id: title,
    title,
    due,
    owner,
    category,
    leadDays,
    rush,
    why,
  });

  it("catches deadlines in the past, after the event, ownerless tasks and missing dietary step", () => {
    const d: ChecklistDraft = {
      kind: "checklist",
      tasks: [task("Book venue", "2026-08-01", "venue"), task("Pay", "2026-12-20"), task("Call", "2026-12-12", "general", "")],
    };
    expect(ids(checkChecklist(d, input, ctx, {}))).toEqual(
      expect.arrayContaining(["checklist.past", "checklist.afterEvent", "checklist.owner", "checklist.dietary"]),
    );
  });
  it("cross-checks that every paid budget line gets booked", () => {
    const d: ChecklistDraft = { kind: "checklist", tasks: [task("Collect diets", "2026-12-15", "dietary")] };
    const snap = { budget: { kind: "budget" as const, total: 100, lines: [line("photo", 90), line("contingency", 10)] } };
    const issues = checkChecklist(d, input, ctx, snap);
    expect(ids(issues)).toContain("checklist.cover.photo");
    expect(ids(issues)).not.toContain("checklist.cover.contingency");
  });
  it("warns about squeezed lead times on rush tasks", () => {
    const d: ChecklistDraft = {
      kind: "checklist",
      tasks: [task("Book the photographer", "2026-12-18", "photo", "Host", 2, true), task("Collect diets", "2026-12-15", "dietary")],
    };
    const lead = checkChecklist(d, input, ctx, {}).find((i) => i.checkId === "checklist.lead.photo");
    expect(lead?.severity).toBe("warning");
  });
  it("hands a date closer than the venue's minimum lead time to the user, and only then", () => {
    const d: ChecklistDraft = {
      kind: "checklist",
      tasks: [task("Book the venue", "2026-12-18", "venue", "Host", 2, true), task("Collect diets", "2026-12-15", "dietary")],
    };
    // Eleven days before a wedding: the venue needs at least 14.
    const soon = checkChecklist(d, input, ctx, {}).find((i) => i.checkId === "checklist.tooSoon");
    expect(soon?.severity).toBe("blocker");
    expect(soon?.evidence).toContain("11 days are left");
    expect(soon?.evidence).toContain("at least 14 days");
    expect(ids(checkChecklist(d, input, ctx, {}))).not.toContain("checklist.lead.venue");
    const kept = { ...input, acceptShortNotice: true };
    expect(checkChecklist(d, kept, ctx, {}).find((i) => i.checkId === "checklist.tooSoon")?.severity).toBe("warning");
    const later = brief({ date: "2027-01-20", constraints: { dietary: true, kids: false, outdoor: false, accessibility: false } });
    expect(ids(checkChecklist(d, later, buildContext(later, TODAY), {}))).not.toContain("checklist.tooSoon");
  });
});

describe("health score", () => {
  it("starts at 100 and drops with problems", () => {
    expect(healthScore([])).toBe(100);
    const w = { checkId: "x", itemId: "budget" as const, severity: "warning" as const, title: "", evidence: "", fix: "", source: "rules" as const };
    expect(healthScore([w, { ...w, severity: "blocker" }])).toBe(69);
  });
});
