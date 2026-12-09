import { describe, expect, it } from "vitest";
import { runToResult } from "@/lib/agents/orchestrator";
import { addDays } from "@/lib/tools/dates";
import { TODAY, brief } from "../support/fixtures";

const PRINT = process.env.DAYRUN_PRINT === "1";

/** Three different briefs, three different days: what breaks depends on the brief, not on a fixed list. */
const SCENARIOS = {
  birthday: brief({ eventType: "birthday", guests: 20, budget: 6000, date: addDays(TODAY, 90), startTime: "18:00" }),
  wedding: brief({ eventType: "wedding", guests: 120, budget: 30000, date: addDays(TODAY, 21), startTime: "16:00" }),
  conference: brief({
    eventType: "conference",
    guests: 400,
    budget: 120000,
    currency: "EUR",
    date: addDays(TODAY, 120),
    startTime: "09:00",
    constraints: { dietary: true, accessibility: true, kids: false, outdoor: true },
  }),
};

async function run(name: keyof typeof SCENARIOS) {
  const { result, trace } = await runToResult(SCENARIOS[name], { today: TODAY });
  if (PRINT) {
    const d = result.dayRun;
    console.log(
      name,
      JSON.stringify(
        {
          staffing: d.first.staffing,
          logistics: d.first.logistics,
          checks: d.first.checks.map((c) => `${c.status} ${c.label}: ${c.detail}`),
          finalChecks: d.final.checks.filter((c) => c.status !== "ok").map((c) => `${c.status} ${c.label}: ${c.detail}`),
          verdicts: d.verdicts.map((v) => v.outcome),
          finish: [d.first.metrics.plannedFinish, d.final.metrics.plannedFinish],
          log: trace.filter((e) => e.t === "log" && e.agent === "workhorse" && e.itemId === "schedule").map((e) => (e as { text: string }).text),
          open: result.openIssues.map((i) => `${i.severity} ${i.checkId}: ${i.title}`),
        },
        null,
        1,
      ),
    );
  }
  return result;
}

describe("three different briefs", () => {
  it("a small, well-funded birthday runs clean and says why", async () => {
    const r = await run("birthday");
    expect(r.dayRun.first.incidents).toEqual([]);
    expect(r.dayRun.verdicts.map((v) => v.outcome)).toEqual(["approved"]);
    // The screen still gets what was checked, each with a norm and its source.
    expect(r.dayRun.first.checks.length).toBeGreaterThanOrEqual(4);
    for (const c of r.dayRun.first.checks) {
      expect(c.status).toBe("ok");
      expect(c.detail).toMatch(/\d/);
      expect(c.source.length).toBeGreaterThan(0);
    }
    // Checks that do not apply are not run: no check-in desk, toilets or coat check for 20 friends indoors in March.
    expect(r.dayRun.first.checks.map((c) => c.id)).not.toEqual(expect.arrayContaining(["checkin"]));
    expect(r.dayRun.first.checks.some((c) => c.id === "toilets" || c.id === "parking")).toBe(false);
  });

  it("a rushed winter wedding for 120 checks the coats, the bar and the crew", async () => {
    const r = await run("wedding");
    const ids = r.dayRun.first.checks.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["bar", "meal", "coatCheck", "parking", "crew", "setup", "overtime"]));
    expect(r.dayRun.verdicts.at(-1)?.outcome).not.toBe("sent_back");
  });

  it("an outdoor conference for 400 checks toilets, rain, access and shifts", async () => {
    const r = await run("conference");
    const ids = r.dayRun.first.checks.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["checkin", "toilets", "accessibility", "weather", "crew", "dietary", "parking"]));
    expect(ids).not.toContain("coatCheck");
    expect(r.dayRun.final.checks.filter((c) => c.status === "blocker" && c.id !== "staffCost")).toEqual([]);
  });
});
