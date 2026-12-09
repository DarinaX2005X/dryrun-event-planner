import type { DayRun, DayVerdict, Issue } from "../domain";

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

/** Sends the day back while it has blockers and rounds are left; after the last round, what is left goes to the user. */
export function judgeDay(run: DayRun, extra: Issue[] = []): DayVerdict {
  const issues = [...dayIssues(run), ...extra];
  const blockers = issues.some((i) => i.severity === "blocker");
  return {
    round: run.round,
    outcome: !blockers ? "approved" : run.round >= MAX_DAY_ROUNDS ? "escalated" : "sent_back",
    issues,
  };
}
