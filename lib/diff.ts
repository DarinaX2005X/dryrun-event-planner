import type { BudgetDraft, ChecklistDraft, ScheduleDraft } from "./domain";
import { money } from "./context";
import { formatDay } from "./tools/dates";

export interface Change {
  item: "budget" | "schedule" | "checklist";
  kind: "added" | "removed" | "changed";
  text: string;
}

interface Plans {
  budget?: BudgetDraft;
  schedule?: ScheduleDraft;
  checklist?: ChecklistDraft;
}

/** Plain-language list of what changed between two versions of a plan. */
export function diffPlans(before: Plans, after: Plans, currency: string): Change[] {
  const out: Change[] = [];
  const fmt = (n: number) => money(n, currency);

  if (before.budget && after.budget) {
    const old = new Map(before.budget.lines.map((l) => [l.category, l]));
    const now = new Map(after.budget.lines.map((l) => [l.category, l]));
    for (const [cat, l] of now) {
      const o = old.get(cat);
      if (!o) out.push({ item: "budget", kind: "added", text: `${l.label} added: ${fmt(l.amount)}` });
      else if (o.amount !== l.amount) out.push({ item: "budget", kind: "changed", text: `${l.label}: ${fmt(o.amount)} to ${fmt(l.amount)}` });
    }
    for (const [cat, o] of old) if (!now.has(cat)) out.push({ item: "budget", kind: "removed", text: `${o.label} dropped (was ${fmt(o.amount)})` });
  }

  if (before.schedule && after.schedule) {
    const old = new Map(before.schedule.blocks.map((b) => [b.title, b]));
    const now = new Map(after.schedule.blocks.map((b) => [b.title, b]));
    for (const [title, b] of now) {
      const o = old.get(title);
      if (!o) out.push({ item: "schedule", kind: "added", text: `${title} added at ${b.start}` });
      else if (o.start !== b.start || o.end !== b.end)
        out.push({ item: "schedule", kind: "changed", text: `${title}: ${o.start}–${o.end} to ${b.start}–${b.end}` });
    }
    for (const [title] of old) if (!now.has(title)) out.push({ item: "schedule", kind: "removed", text: `${title} removed` });
    const a = before.schedule.staffing;
    const b = after.schedule.staffing;
    if (b) {
      const roles: [keyof typeof b & ("bartenders" | "checkin" | "servers" | "buffetLines"), string][] = [
        ["bartenders", "Bartenders"],
        ["checkin", "Check-in stations"],
        ["servers", "Servers"],
        ["buffetLines", "Serving lines"],
      ];
      for (const [key, label] of roles) {
        const was = a?.[key];
        if (was === undefined) continue;
        if (was !== b[key]) out.push({ item: "schedule", kind: "changed", text: `${label}: ${was} to ${b[key]}` });
      }
    }
  }

  if (before.checklist && after.checklist) {
    const old = new Map(before.checklist.tasks.map((t) => [t.title, t]));
    const now = new Map(after.checklist.tasks.map((t) => [t.title, t]));
    for (const [title, t] of now) {
      const o = old.get(title);
      if (!o) out.push({ item: "checklist", kind: "added", text: `${title}, due ${formatDay(t.due, false)}` });
      else if (o.due !== t.due)
        out.push({ item: "checklist", kind: "changed", text: `${title}: due ${formatDay(o.due, false)} to ${formatDay(t.due, false)}` });
    }
    for (const [title] of old) if (!now.has(title)) out.push({ item: "checklist", kind: "removed", text: `${title} removed` });
  }
  return out;
}
