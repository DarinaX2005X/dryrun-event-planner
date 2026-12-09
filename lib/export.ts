import type { PlanResult } from "./domain";
import { money } from "./context";
import { PROFILES } from "./profiles";
import { addDays, formatDay } from "./tools/dates";

/** Escapes text for an iCalendar property value (RFC 5545, 3.3.11). */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds lines longer than 75 octets as the spec requires. */
function fold(line: string): string {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = " " + rest.slice(74);
  }
  parts.push(rest);
  return parts.join("\r\n");
}

const compact = (iso: string) => iso.replace(/-/g, "");

/** Calendar file with the event itself and an all-day entry per checklist deadline. */
export function toIcs(plan: PlanResult, stamp: string = new Date().toISOString()): string {
  const dtstamp = stamp.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const name = plan.input.title || PROFILES[plan.input.eventType].label;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Dry Run//Event plan//EN", "CALSCALE:GREGORIAN"];
  const first = plan.schedule.blocks.find((b) => b.kind !== "weather" && b.kind !== "setup") ?? plan.schedule.blocks[0];
  const last = plan.schedule.blocks[plan.schedule.blocks.length - 1];
  const t = (hhmm: string) => hhmm.replace(":", "") + "00";
  lines.push(
    "BEGIN:VEVENT",
    `UID:event-${compact(plan.input.date)}-${plan.input.eventType}@dryrun`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${compact(plan.input.date)}T${t(first?.start ?? plan.input.startTime)}`,
    `DTEND:${compact(plan.input.date)}T${t(last?.end ?? plan.input.startTime)}`,
    `SUMMARY:${icsEscape(name)}`,
    `DESCRIPTION:${icsEscape(plan.schedule.blocks.map((b) => `${b.start}-${b.end} ${b.title}`).join("\n"))}`,
    ...(plan.input.city ? [`LOCATION:${icsEscape(plan.input.city)}`] : []),
    "END:VEVENT",
  );
  for (const task of plan.checklist.tasks) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${task.id}-${compact(task.due)}@dryrun`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${compact(task.due)}`,
      `DTEND;VALUE=DATE:${compact(addDays(task.due, 1))}`,
      `SUMMARY:${icsEscape(`${task.title} (${task.owner})`)}`,
      `DESCRIPTION:${icsEscape(`For ${name}. ${task.why.reason}`)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Readable Markdown copy of the whole plan. */
export function toMarkdown(plan: PlanResult): string {
  const { input } = plan;
  const name = input.title || PROFILES[input.eventType].label;
  const out: string[] = [];
  out.push(`# ${name}`, "");
  out.push(`${formatDay(input.date)}, ${input.guests} guests, ${money(input.budget, input.currency)}${input.city ? `, ${input.city}` : ""}.`, "");
  out.push(`Plan health: ${plan.health}/100 after ${plan.rounds} review round${plan.rounds === 1 ? "" : "s"}.`, "");
  out.push("## Schedule", "", "| Time | Block | Owner |", "| --- | --- | --- |");
  for (const b of plan.schedule.blocks) out.push(`| ${b.start}–${b.end} | ${b.title} | ${b.owner} |`);
  out.push("", "## Budget", "", "| Category | Amount | Share |", "| --- | ---: | ---: |");
  for (const l of plan.budget.lines) out.push(`| ${l.label} | ${money(l.amount, input.currency)} | ${((l.amount / input.budget) * 100).toFixed(1)}% |`);
  out.push(
    `| **Total** | **${money(
      plan.budget.lines.reduce((s, l) => s + l.amount, 0),
      input.currency,
    )}** | 100% |`,
  );
  out.push("", "## Checklist", "");
  for (const t of plan.checklist.tasks) out.push(`- [ ] ${formatDay(t.due)}: ${t.title} (${t.owner})${t.rush ? " (rush)" : ""}`);
  if (plan.openIssues.length) {
    out.push("", "## Open risks", "");
    for (const i of plan.openIssues) out.push(`- **${i.title}.** ${i.evidence} ${i.fix}`);
  }
  return out.join("\n") + "\n";
}
