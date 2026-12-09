import type { ChecklistTask, Why } from "../domain";
import { addDays, daysBetween } from "./dates";

export interface TaskSpec {
  title: string;
  category: ChecklistTask["category"];
  lead: number;
  owner: string;
  why: Why;
}

/**
 * Lead-time tool. Turns "N days before the event" into due dates. When the
 * event is closer than a task's usual lead time, it compresses the long lead
 * times into the days that are actually left, keeps the original order, and
 * marks those tasks as rush. Nothing is ever due in the past or after the event.
 */
export function scheduleTasks(specs: TaskSpec[], eventDate: string, today: string): ChecklistTask[] {
  const daysLeft = Math.max(0, daysBetween(today, eventDate));
  const window = Math.max(daysLeft - 1, 0); // latest useful due date is the day before
  const maxLead = Math.max(...specs.map((s) => s.lead), 1);
  const keep = Math.floor(window * 0.5);

  const mapped = specs.map((spec, i) => {
    let lead = spec.lead;
    let rush = false;
    if (daysLeft <= 1) {
      lead = daysLeft;
      rush = spec.lead > daysLeft;
    } else if (lead > window) {
      // Map [keep, maxLead] linearly onto [keep, window].
      const span = Math.max(maxLead - keep, 1);
      lead = Math.round(keep + ((lead - keep) / span) * (window - keep));
      lead = Math.min(Math.max(lead, 1), window);
      rush = true;
    }
    return {
      id: `t${i + 1}`,
      title: spec.title,
      due: addDays(eventDate, -lead),
      owner: spec.owner,
      category: spec.category,
      leadDays: lead,
      rush,
      why: spec.why,
    } satisfies ChecklistTask;
  });

  return mapped.sort((a, b) => a.due.localeCompare(b.due) || b.leadDays - a.leadDays);
}
