import { expect, test } from "@playwright/test";
import type { PlanResult, TraceEvent } from "../../lib/domain";

/**
 * The plan API over real HTTP on the production build, without a key:
 * the stream carries the agents' work and the day run, and bad input is
 * refused before anything runs. Runs once (desktop project only).
 */

const inAMonth = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

test.describe("plan API", () => {
  test.skip(({ isMobile }) => isMobile, "API checks run once");

  test("streams the work, the day run and a result whose day holds", async ({ request }) => {
    const res = await request.post("/api/plan", {
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
      data: {
        input: {
          eventType: "wedding",
          date: inAMonth(),
          startTime: "16:00",
          budget: 30000,
          currency: "USD",
          guests: 80,
          constraints: { dietary: false, accessibility: false, kids: false, outdoor: false },
        },
      },
      timeout: 60_000,
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/x-ndjson");
    const events = (await res.text())
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as TraceEvent);

    expect(events[0]).toEqual({ t: "mode", mode: "offline" });
    const order = events.map((e) => e.t);
    expect(order).toContain("verdict");
    expect(order.indexOf("dayrun")).toBeGreaterThan(order.lastIndexOf("verdict"));
    expect(order).toContain("dayverdict");

    const result = (events.find((e) => e.t === "result") as { result: PlanResult }).result;
    expect(result.mode).toBe("offline");
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(30000);
    // USD 375 a guest is a sound wedding budget a month out: review has nothing to send back.
    expect(result.verdicts.every((v) => v.outcome === "approved")).toBe(true);
    // The day ends settled: either it held as planned, or blockers were fixed or handed to the user.
    const day = result.dayRun.verdicts.map((v) => v.outcome);
    expect(day.at(-1)).not.toBe("sent_back");
    const blockers = result.dayRun.first.incidents.filter((i) => i.severity === "blocker");
    if (blockers.length === 0) expect(day).toEqual(["approved"]);
    else expect(day[0]).not.toBe("approved");
    expect(result.dayRun.final.slices.length).toBeGreaterThan(50);
  });

  test("sends back a budget that leaves too little food per guest", async ({ request }) => {
    const res = await request.post("/api/plan", {
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.12" },
      data: {
        input: {
          eventType: "wedding",
          date: inAMonth(),
          startTime: "16:00",
          budget: 9000,
          currency: "USD",
          guests: 120,
          constraints: { dietary: false, accessibility: false, kids: false, outdoor: false },
        },
      },
      timeout: 60_000,
    });
    expect(res.status()).toBe(200);
    const events = (await res.text())
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as TraceEvent);
    const budget = events.flatMap((e) => (e.t === "verdict" && e.verdict.itemId === "budget" ? [e.verdict] : []));
    expect(budget[0].outcome).toBe("sent_back");
    expect(budget[0].issues.map((i) => i.checkId)).toContain("budget.cateringFloor");
    expect(budget.at(-1)?.outcome).toBe("approved");
  });

  test("refuses nonsense before it runs", async ({ request }) => {
    const bad = await request.post("/api/plan", {
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.11" },
      data: { input: { eventType: "wedding", date: "2020-01-01", startTime: "25:00", budget: 0, currency: "USD", guests: 9000 } },
    });
    expect(bad.status()).toBe(400);
    const body = (await bad.json()) as { error: string; fields: { path: string }[] };
    expect(body.fields.length).toBeGreaterThan(0);

    const mode = await request.get("/api/plan");
    expect(await mode.json()).toEqual({ mode: "offline" });
  });
});
