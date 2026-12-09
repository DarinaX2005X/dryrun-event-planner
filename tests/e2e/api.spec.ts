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
    expect(events.find((e) => e.t === "dayverdict")).toMatchObject({ verdict: { outcome: "sent_back" } });

    const result = (events.find((e) => e.t === "result") as { result: PlanResult }).result;
    expect(result.mode).toBe("offline");
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(30000);
    expect(result.dayRun.first.incidents.length).toBeGreaterThan(0);
    expect(result.dayRun.verdicts.at(-1)?.outcome).toBe("approved");
    expect(result.dayRun.final.slices.length).toBeGreaterThan(50);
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
