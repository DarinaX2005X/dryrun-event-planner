import "server-only";
import { z } from "zod";
import type { Brief, BudgetCategory, Draft, EventInput, Issue, ItemId } from "../domain";
import { BUDGET_CATEGORIES } from "../domain";
import { CATEGORY_CAP, CATEGORY_LABEL, DEFAULT_CAP, PROFILES } from "../profiles";
import { allocate, budgetStep } from "../tools/allocator";
import { buildSchedule } from "../tools/scheduleBuilder";
import { scheduleTasks } from "../tools/checklistBuilder";
import { fromMinutes, toMinutes } from "../tools/dates";
import { money } from "../context";
import { assignRoles, type RoleKey } from "../agents/mastermind";
import { addSideTracks } from "../agents/workhorse";
import { setupNeeded } from "../dayrun";
import type { AgentModel } from "../agents/orchestrator";
import type { Snapshot } from "../checks";
import {
  DEVIL_DAY_PROMPT,
  DEVIL_PROMPT,
  MASTERMIND_PROMPT,
  WORKHORSE_BUDGET_PROMPT,
  WORKHORSE_CHECKLIST_PROMPT,
  WORKHORSE_DAY_PROMPT,
  WORKHORSE_SCHEDULE_PROMPT,
} from "../agents/prompts";
import { chatJson, type Fetcher, type LlmConfig } from "./openrouter";

const text = (max: number) => z.string().transform((s) => s.replace(/\s+/g, " ").trim().slice(0, max));

const BriefReply = z.object({
  summary: text(400),
  decisions: z
    .array(z.object({ topic: text(40), text: text(300) }))
    .max(3)
    .default([]),
});
const BudgetItem = z.object({
  category: z.enum(BUDGET_CATEGORIES),
  weight: z.number().min(0).max(100),
  note: text(80).default(""),
  reason: text(200).default(""),
});
const ScheduleItem = z.object({
  title: text(60),
  minutes: z.number().int().min(5).max(480),
  kind: z.enum(["guests", "meal", "program", "kids", "weather"]),
  owner: text(40),
  note: text(120).default(""),
  reason: text(160).default(""),
});
const ChecklistItem = z.object({
  title: text(90),
  category: z.union([z.enum(BUDGET_CATEGORIES), z.literal("general"), z.literal("dietary")]),
  leadDays: z.number().int().min(1).max(400),
  owner: z.enum(["lead", "logistics", "program", "finance"]),
  reason: text(160).default(""),
});
type BudgetItemT = z.infer<typeof BudgetItem>;
type ScheduleItemT = z.infer<typeof ScheduleItem>;
type ChecklistItemT = z.infer<typeof ChecklistItem>;

const BudgetReply = z.object({ lines: z.array(BudgetItem).min(2).max(15) });
const ScheduleReply = z.object({ blocks: z.array(ScheduleItem).min(2).max(14) });
const ChecklistReply = z.object({ tasks: z.array(ChecklistItem).min(4).max(20) });

/** Re-plan answer: a small edit list against the approved draft instead of a new draft. */
const patchOf = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    remove: z.array(text(120)).max(12).default([]),
    update: z
      .array(z.object({ key: text(120), value: z.number().min(0).max(1000), note: text(120).optional() }))
      .max(12)
      .default([]),
    add: z.array(item).max(6).default([]),
  });
const BudgetPatch = patchOf(BudgetItem);
const SchedulePatch = patchOf(ScheduleItem);
const ChecklistPatch = patchOf(ChecklistItem);

const count = z.number().int().min(0).max(20_000).optional();
const DayReply = z.object({
  staffing: z.object({ bartenders: count, checkin: count, servers: count, buffetLines: count }).partial().default({}),
  logistics: z
    .object({ toilets: count, accessibleToilets: count, coatCheck: count, parking: count, crewMeals: count, specialMeals: count, kidsHosts: count })
    .partial()
    .default({}),
  reason: text(300).default(""),
});

const CritiqueReply = z.object({
  issues: z
    .array(z.object({ severity: z.enum(["blocker", "warning"]), title: text(90), evidence: text(240), fix: text(200) }))
    .max(3)
    .default([]),
});

/** Compact, model-friendly description of the brief and shared numbers. */
function briefFacts(input: EventInput, brief: Brief) {
  const c = brief.context;
  return {
    event: PROFILES[input.eventType].label,
    title: input.title || undefined,
    date: input.date,
    today: c.today,
    daysLeft: c.daysLeft,
    pace: c.pace,
    startTime: input.startTime,
    guests: input.guests,
    budget: money(input.budget, input.currency),
    budgetPerGuest: money(c.perGuest, input.currency),
    budgetTier: c.budgetTier,
    foodMinPerGuest: money(c.cateringBand.min, input.currency),
    foodTypicalPerGuest: money(c.cateringBand.typical, input.currency),
    city: input.city || undefined,
    constraints: input.constraints,
    cancelledVendor: input.cancelledVendor,
    notes: input.notes || undefined,
  };
}

/** A draft written back in the JSON shape the model answers with. */
function budgetItems(d: Draft & { kind: "budget" }): BudgetItemT[] {
  return d.lines.map((l) => ({ category: l.category, weight: Math.round((l.amount / d.total) * 1000) / 10, note: l.note, reason: l.why.reason }));
}
function scheduleItems(d: Draft & { kind: "schedule" }): ScheduleItemT[] {
  return d.blocks
    .filter((b) => b.kind !== "setup" && b.kind !== "wrap")
    .map((b) => ({
      title: b.title,
      minutes: Math.max(5, toMinutes(b.end) - toMinutes(b.start)),
      kind: b.kind as ScheduleItemT["kind"],
      owner: b.owner,
      note: b.note,
      reason: b.why.reason,
    }));
}
function checklistItems(d: Draft & { kind: "checklist" }, roles: Record<RoleKey, string>): ChecklistItemT[] {
  const keyOf = (owner: string) => (Object.keys(roles) as RoleKey[]).find((k) => roles[k] === owner) ?? "lead";
  return d.tasks.map((t) => ({ title: t.title, category: t.category, leadDays: Math.max(1, t.leadDays), owner: keyOf(t.owner), reason: t.why.reason }));
}

/**
 * Applies a re-plan edit list. Entries the model does not mention stay exactly
 * as they were, so the "What changed" list shows only what the change caused.
 */
export function applyPatch<T>(
  items: T[],
  keyOf: (t: T) => string,
  setValue: (t: T, value: number, note?: string) => T,
  patch: { remove: string[]; update: { key: string; value: number; note?: string }[]; add: T[] },
): T[] {
  const norm = (k: string) => k.trim().toLowerCase();
  const removed = new Set(patch.remove.map(norm));
  const updates = new Map(patch.update.map((u) => [norm(u.key), u]));
  const kept = items
    .filter((t) => !removed.has(norm(keyOf(t))))
    .map((t) => {
      const u = updates.get(norm(keyOf(t)));
      return u ? setValue(t, u.value, u.note) : t;
    });
  const existing = new Set(kept.map((t) => norm(keyOf(t))));
  return [...kept, ...patch.add.filter((t) => !existing.has(norm(keyOf(t))))];
}

function replanText(brief: Brief, current: unknown, keyName: string, valueName: string): string {
  return [
    `RE-PLAN. What changed: ${brief.change}`,
    `Your approved answer before the change is below. Reply with an edit list only: "remove" (${keyName}s to drop), "update" ({"key": ${keyName}, "value": new ${valueName}}) and "add" (new entries in the usual format). Leave out everything the change does not affect; it stays as it is.`,
    `Reply with JSON only: {"remove": [], "update": [], "add": []}`,
    `Approved answer: ${JSON.stringify(current)}`,
  ].join("\n");
}

function feedbackText(feedback: Issue[]): string {
  const blockers = feedback.filter((i) => i.severity === "blocker");
  if (blockers.length === 0) return "";
  return `\n\nDevil's Advocate sent your previous draft back. Fix requests:\n${blockers.map((i, n) => `${n + 1}. ${i.title}. Evidence: ${i.evidence} Fix: ${i.fix}`).join("\n")}`;
}

function draftSummary(d: Draft | undefined): unknown {
  if (!d) return undefined;
  switch (d.kind) {
    case "budget":
      return d.lines.map((l) => `${l.label} [${l.category}]: ${l.amount} (${((l.amount / d.total) * 100).toFixed(1)}%)`);
    case "schedule":
      return d.blocks.map((b) => `${b.start}-${b.end} ${b.title} (${b.kind})`);
    case "checklist":
      return d.tasks.map((t) => `${t.due} ${t.title} [${t.category}] ${t.owner}`);
  }
}

/* Tool steps: the model proposes, these turn proposals into exact numbers. */

function budgetFrom(items: BudgetItemT[], input: EventInput): Draft {
  const weights: Partial<Record<BudgetCategory, number>> = {};
  const meta = new Map<BudgetCategory, { note: string; reason: string }>();
  for (const l of items) {
    weights[l.category] = (weights[l.category] ?? 0) + l.weight;
    meta.set(l.category, { note: l.note, reason: l.reason });
  }
  const caps: Partial<Record<BudgetCategory, number>> = {};
  for (const c of Object.keys(weights) as BudgetCategory[]) caps[c] = CATEGORY_CAP[c] ?? DEFAULT_CAP;
  const alloc = allocate({ total: input.budget, weights, caps, step: budgetStep(input.budget) });
  return {
    kind: "budget",
    total: input.budget,
    lines: (Object.keys(alloc.amounts) as BudgetCategory[])
      .filter((c) => (alloc.amounts[c] ?? 0) > 0)
      .map((c) => ({
        category: c,
        label: CATEGORY_LABEL[c],
        amount: alloc.amounts[c] ?? 0,
        note: meta.get(c)?.note ?? "",
        why: { agent: "workhorse", reason: meta.get(c)?.reason || "Proposed by Workhorse; exact amount from the allocator." },
      })),
  };
}

function scheduleFrom(items: ScheduleItemT[], input: EventInput, roles: Record<RoleKey, string>): Draft {
  const main = items.filter((b) => b.kind !== "kids" && b.kind !== "weather");
  const setup = setupNeeded(input);
  const built = buildSchedule(
    main.map((b) => ({
      title: b.title,
      minutes: b.minutes,
      owner: b.owner,
      kind: b.kind as "guests" | "meal" | "program",
      note: b.note,
      why: { agent: "workhorse" as const, reason: b.reason || "Proposed by Workhorse; times from the schedule builder." },
    })),
    input.startTime,
    { minutes: setup, owner: roles.logistics, why: { agent: "workhorse", reason: `${setup} minutes of setup for ${input.guests} guests.` } },
    { minutes: 45, owner: roles.logistics, why: { agent: "workhorse", reason: "Leave time to settle with vendors." } },
  );
  const side = (kind: "kids" | "weather") => {
    const b = items.find((x) => x.kind === kind);
    return b ? { title: b.title, owner: b.owner, note: b.note, reason: b.reason || "Proposed by Workhorse." } : undefined;
  };
  return { kind: "schedule", blocks: addSideTracks(built.blocks, { kids: side("kids"), weather: side("weather") }) };
}

function checklistFrom(items: ChecklistItemT[], input: EventInput, brief: Brief, roles: Record<RoleKey, string>): Draft {
  const tasks = scheduleTasks(
    items.map((t) => ({
      title: t.title,
      category: t.category,
      lead: t.leadDays,
      owner: roles[t.owner],
      why: { agent: "workhorse" as const, reason: t.reason || "Proposed by Workhorse; due date from the lead-time calculator." },
    })),
    input.date,
    brief.context.today,
  );
  return { kind: "checklist", tasks };
}

export function createOpenRouterModel(cfg: LlmConfig, fetcher: Fetcher = fetch): AgentModel {
  const ask = <T>(system: string, user: string, schema: z.ZodType<T>) => chatJson(cfg, system, user, schema, fetcher);
  const shortName = cfg.model.split("/").pop() ?? cfg.model;

  return {
    name: shortName,

    async enrichBrief(input, brief) {
      const reply = await ask(
        MASTERMIND_PROMPT,
        JSON.stringify({ brief: briefFacts(input, brief), ruleDecisions: brief.decisions.map((d) => d.text) }),
        BriefReply,
      );
      return {
        summary: reply.summary,
        decisions: reply.decisions.map((d, i) => ({ id: `ai${i + 1}`, topic: d.topic, text: d.text })),
      };
    },

    async work(itemId: ItemId, input, brief, snap: Snapshot, previous, feedback) {
      const roles = assignRoles(input);
      const facts = { brief: briefFacts(input, brief), budgetLines: itemId === "checklist" ? draftSummary(snap.budget) : undefined };
      const fixes = feedbackText(feedback);
      const replan = Boolean(brief.change && previous && previous.kind === itemId);

      if (itemId === "budget") {
        if (replan && previous?.kind === "budget") {
          const current = budgetItems(previous);
          const patch = await ask(
            WORKHORSE_BUDGET_PROMPT,
            `${JSON.stringify(facts)}\n\n${replanText(brief, current, "category", "weight")}${fixes}`,
            BudgetPatch,
          );
          return budgetFrom(
            applyPatch(
              current,
              (l) => l.category,
              (l, v, n) => ({ ...l, weight: v, note: n ?? l.note }),
              patch,
            ),
            input,
          );
        }
        const prior = previous?.kind === "budget" ? { previousAnswer: budgetItems(previous) } : {};
        const reply = await ask(WORKHORSE_BUDGET_PROMPT, JSON.stringify({ ...facts, ...prior }) + fixes, BudgetReply);
        return budgetFrom(reply.lines, input);
      }

      if (itemId === "schedule") {
        if (replan && previous?.kind === "schedule") {
          const current = scheduleItems(previous);
          const patch = await ask(
            WORKHORSE_SCHEDULE_PROMPT,
            `${JSON.stringify(facts)}\n\n${replanText(brief, current, "title", "minutes")}${fixes}`,
            SchedulePatch,
          );
          return scheduleFrom(
            applyPatch(
              current,
              (b) => b.title,
              (b, v, n) => ({ ...b, minutes: Math.max(5, Math.round(v)), note: n ?? b.note }),
              patch,
            ),
            input,
            roles,
          );
        }
        const prior = previous?.kind === "schedule" ? { previousAnswer: scheduleItems(previous) } : {};
        const reply = await ask(WORKHORSE_SCHEDULE_PROMPT, JSON.stringify({ ...facts, ...prior }) + fixes, ScheduleReply);
        return scheduleFrom(reply.blocks, input, roles);
      }

      if (replan && previous?.kind === "checklist") {
        const current = checklistItems(previous, roles);
        const patch = await ask(
          WORKHORSE_CHECKLIST_PROMPT,
          `${JSON.stringify(facts)}\n\n${replanText(brief, current, "title", "leadDays")}${fixes}`,
          ChecklistPatch,
        );
        return checklistFrom(
          applyPatch(
            current,
            (t) => t.title,
            (t, v) => ({ ...t, leadDays: Math.max(1, Math.round(v)) }),
            patch,
          ),
          input,
          brief,
          roles,
        );
      }
      const prior = previous?.kind === "checklist" ? { previousAnswer: checklistItems(previous, roles) } : {};
      const reply = await ask(WORKHORSE_CHECKLIST_PROMPT, JSON.stringify({ ...facts, ...prior }) + fixes, ChecklistReply);
      return checklistFrom(reply.tasks, input, brief, roles);
    },

    async critique(draft, input, brief, ruleIssues, round) {
      const reply = await ask(
        DEVIL_PROMPT,
        JSON.stringify({
          round,
          brief: briefFacts(input, brief),
          item: draft.kind,
          work: draftSummary(draft),
          ruleFindings: ruleIssues.map((i) => `${i.severity}: ${i.title}`),
        }),
        CritiqueReply,
      );
      return reply.issues.map((i, n) => ({
        checkId: `llm.${draft.kind}.${n + 1}`,
        itemId: draft.kind,
        severity: i.severity,
        title: i.title,
        evidence: i.evidence,
        fix: i.fix,
        source: "llm" as const,
      }));
    },

    async planDay(input, brief, schedule) {
      const s = schedule.staffing;
      const l = schedule.logistics;
      if (!s || !l) return null;
      const reply = await ask(
        WORKHORSE_DAY_PROMPT,
        JSON.stringify({
          brief: briefFacts(input, brief),
          runOfShow: draftSummary(schedule),
          proposal: {
            staffing: { bartenders: s.bartenders, checkin: s.checkin, servers: s.servers, buffetLines: s.buffetLines, service: s.service },
            logistics: {
              toilets: l.toilets,
              accessibleToilets: l.accessibleToilets,
              coatCheck: l.coatCheck,
              parking: l.parking,
              planB: l.planB,
              crewMeals: l.crewMeals,
              crewShifts: l.crewShifts,
              specialMeals: l.specialMeals,
              kidsHosts: l.kidsHosts,
            },
            reasons: [s.why.reason, l.why.reason],
          },
        }),
        DayReply,
      );
      const drop = <T extends Record<string, number | undefined>>(o: T) =>
        Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
      return { staffing: drop(reply.staffing), logistics: drop(reply.logistics), reason: reply.reason || undefined };
    },

    async critiqueDay(run, input, brief) {
      const reply = await ask(
        DEVIL_DAY_PROMPT,
        JSON.stringify({
          brief: briefFacts(input, brief),
          staff: { bartenders: run.staffing.bartenders, checkinStations: run.staffing.checkin, servers: run.staffing.servers, service: run.staffing.service },
          runOfShow: run.blocks.map((b) => `${b.plannedStart}-${b.plannedEnd} planned, ${b.actualStart}-${b.actualEnd} simulated: ${b.title} (${b.kind})`),
          numbers: run.metrics,
          simulatorFound: run.incidents.map((i) => `${i.severity}: ${i.title}`),
        }),
        CritiqueReply,
      );
      return reply.issues.slice(0, 2).map((i, n) => ({
        checkId: `llm.day.${n + 1}`,
        itemId: "schedule" as const,
        severity: "warning" as const,
        title: i.title,
        evidence: i.evidence,
        fix: i.fix,
        source: "llm" as const,
      }));
    },
  };
}
