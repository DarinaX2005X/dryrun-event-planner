import "server-only";
import { z } from "zod";
import type { Brief, BudgetCategory, Draft, EventInput, Issue, ItemId } from "../domain";
import { BUDGET_CATEGORIES } from "../domain";
import { CATEGORY_CAP, CATEGORY_LABEL, DEFAULT_CAP, PROFILES } from "../profiles";
import { allocate } from "../tools/allocator";
import { buildSchedule } from "../tools/scheduleBuilder";
import { scheduleTasks } from "../tools/checklistBuilder";
import { fromMinutes, toMinutes } from "../tools/dates";
import { money } from "../context";
import { assignRoles, type RoleKey } from "../agents/mastermind";
import { addSideTracks } from "../agents/workhorse";
import type { AgentModel } from "../agents/orchestrator";
import type { Snapshot } from "../checks";
import {
  DEVIL_PROMPT,
  MASTERMIND_PROMPT,
  WORKHORSE_BUDGET_PROMPT,
  WORKHORSE_CHECKLIST_PROMPT,
  WORKHORSE_SCHEDULE_PROMPT,
} from "../agents/prompts";
import { chatJson, type Fetcher, type LlmConfig } from "./openrouter";

const text = (max: number) => z.string().transform((s) => s.replace(/\s+/g, " ").trim().slice(0, max));

const BriefReply = z.object({
  summary: text(400),
  decisions: z.array(z.object({ topic: text(40), text: text(300) })).max(3).default([]),
});
const BudgetReply = z.object({
  lines: z
    .array(z.object({ category: z.enum(BUDGET_CATEGORIES), weight: z.number().min(0).max(100), note: text(80).default(""), reason: text(200).default("") }))
    .min(2)
    .max(15),
});
const ScheduleReply = z.object({
  blocks: z
    .array(
      z.object({
        title: text(60),
        minutes: z.number().int().min(5).max(480),
        kind: z.enum(["guests", "meal", "program", "kids", "weather"]),
        owner: text(40),
        note: text(120).default(""),
        reason: text(160).default(""),
      }),
    )
    .min(2)
    .max(14),
});
const ChecklistReply = z.object({
  tasks: z
    .array(
      z.object({
        title: text(90),
        category: z.union([z.enum(BUDGET_CATEGORIES), z.literal("general"), z.literal("dietary")]),
        leadDays: z.number().int().min(1).max(400),
        owner: z.enum(["lead", "logistics", "program", "finance"]),
        reason: text(160).default(""),
      }),
    )
    .min(4)
    .max(20),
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

/**
 * A draft written back in the exact JSON shape the model answers with, so a
 * revision or a re-plan is an edit of the model's own previous answer.
 */
function asReply(d: Draft, roles: Record<RoleKey, string>): unknown {
  switch (d.kind) {
    case "budget":
      return { lines: d.lines.map((l) => ({ category: l.category, weight: Math.round((l.amount / d.total) * 1000) / 10, note: l.note, reason: l.why.reason })) };
    case "schedule":
      return {
        blocks: d.blocks
          .filter((b) => b.kind !== "setup" && b.kind !== "wrap")
          .map((b) => ({ title: b.title, minutes: Math.max(5, toMinutes(b.end) - toMinutes(b.start)), kind: b.kind, owner: b.owner, note: b.note, reason: b.why.reason })),
      };
    case "checklist": {
      const keyOf = (owner: string) => (Object.keys(roles) as RoleKey[]).find((k) => roles[k] === owner) ?? "lead";
      return { tasks: d.tasks.map((t) => ({ title: t.title, category: t.category, leadDays: Math.max(1, t.leadDays), owner: keyOf(t.owner), reason: t.why.reason })) };
    }
  }
}

/** On a re-plan the model edits its approved answer instead of starting over, so the diff shows only real changes. */
function changeText(brief: Brief, previous: Draft | undefined, roles: Record<RoleKey, string>): string {
  if (!brief.change || !previous) return "";
  return [
    "",
    "",
    `RE-PLAN. What changed: ${brief.change}`,
    "This is your approved answer from before the change. Return it again as JSON, copying every entry exactly as it is, and edit only the few entries this change requires (add, remove or adjust them). Keep all other titles, categories and numbers unchanged.",
    JSON.stringify(asReply(previous, roles)),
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
      return d.blocks
        .filter((b) => b.kind !== "setup" && b.kind !== "wrap")
        .map((b) => `${b.start}-${b.end} ${b.title} | kind ${b.kind} | ${toMinutes(b.end) - toMinutes(b.start)} min | ${b.owner}`);
    case "checklist":
      return d.tasks.map((t) => `${t.due} ${t.title} | category ${t.category} | ${t.leadDays} days before | ${t.owner}`);
  }
}

export function createOpenRouterModel(cfg: LlmConfig, fetcher: Fetcher = fetch): AgentModel {
  const ask = <T,>(system: string, user: string, schema: z.ZodType<T>) => chatJson(cfg, system, user, schema, fetcher);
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
      const facts = JSON.stringify({ brief: briefFacts(input, brief), previousAnswer: previous && !brief.change ? asReply(previous, roles) : undefined });

      if (itemId === "budget") {
        const reply = await ask(WORKHORSE_BUDGET_PROMPT, facts + changeText(brief, previous, roles) + feedbackText(feedback), BudgetReply);
        const weights: Partial<Record<BudgetCategory, number>> = {};
        const meta = new Map<BudgetCategory, { note: string; reason: string }>();
        for (const l of reply.lines) {
          weights[l.category] = (weights[l.category] ?? 0) + l.weight;
          meta.set(l.category, { note: l.note, reason: l.reason });
        }
        const caps: Partial<Record<BudgetCategory, number>> = {};
        for (const c of Object.keys(weights) as BudgetCategory[]) caps[c] = CATEGORY_CAP[c] ?? DEFAULT_CAP;
        const alloc = allocate({ total: input.budget, weights, caps });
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

      if (itemId === "schedule") {
        const reply = await ask(WORKHORSE_SCHEDULE_PROMPT, facts + changeText(brief, previous, roles) + feedbackText(feedback), ScheduleReply);
        const main = reply.blocks.filter((b) => b.kind !== "kids" && b.kind !== "weather");
        const setup = input.guests > 150 ? 150 : input.guests > 60 ? 120 : 60;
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
          const b = reply.blocks.find((x) => x.kind === kind);
          return b ? { title: b.title, owner: b.owner, note: b.note, reason: b.reason || "Proposed by Workhorse." } : undefined;
        };
        return { kind: "schedule", blocks: addSideTracks(built.blocks, { kids: side("kids"), weather: side("weather") }) };
      }

      const reply = await ask(
        WORKHORSE_CHECKLIST_PROMPT,
        JSON.stringify({ brief: briefFacts(input, brief), budgetLines: draftSummary(snap.budget), previousAnswer: previous && !brief.change ? asReply(previous, roles) : undefined }) + changeText(brief, previous, roles) + feedbackText(feedback),
        ChecklistReply,
      );
      const tasks = scheduleTasks(
        reply.tasks.map((t) => ({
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
  };
}
