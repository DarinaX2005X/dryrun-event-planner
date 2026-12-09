import type { DayIncidentKind, DayRun, DayVerdict, Issue } from "../domain";

/** Day incidents the fixer cannot change by itself: they need money or a decision from the user. */
export const USER_LEVEL_DAY_KINDS = new Set<DayIncidentKind>(["staffCost", "curfew"]);

/** Devil's Advocate on the day run: every incident becomes an issue against the run of show, with the simulator's numbers as evidence. */
export function dayIssues(run: DayRun): Issue[] {
  return run.incidents.map((i) => ({
    checkId: `day.${i.kind}`,
    itemId: "schedule",
    severity: i.severity,
    title: i.title,
    evidence: i.evidence,
    fix: i.fix,
    source: "rules",
  }));
}

export const MAX_DAY_ROUNDS = 3;

/**
 * Sends the day back while it has blockers the fixer can act on and rounds are left.
 * Blockers only the user can settle, or anything left after the last round, go to the user.
 */
export function judgeDay(run: DayRun, extra: Issue[] = []): DayVerdict {
  const issues = [...dayIssues(run), ...extra];
  const blockers = issues.filter((i) => i.severity === "blocker");
  const fixable = blockers.filter((i) => !USER_LEVEL_DAY_KINDS.has(i.checkId.replace(/^day\./, "") as DayIncidentKind));
  return {
    round: run.round,
    outcome: blockers.length === 0 ? "approved" : fixable.length === 0 || run.round >= MAX_DAY_ROUNDS ? "escalated" : "sent_back",
    issues,
  };
}
