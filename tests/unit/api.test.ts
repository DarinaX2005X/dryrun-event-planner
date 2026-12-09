import { describe, expect, it } from "vitest";
import { handlePlan, type HandlerDeps } from "@/lib/server/planHandler";
import { LruCache, RateLimiter } from "@/lib/server/guards";
import type { TraceEvent } from "@/lib/domain";
import type { AgentModel } from "@/lib/agents/orchestrator";

const NOW = () => new Date("2026-12-09T10:00:00Z");
const input = { eventType: "birthday", date: "2026-12-30", startTime: "18:00", budget: 3000, currency: "USD", guests: 40 };

function deps(extra: Partial<HandlerDeps> = {}): HandlerDeps {
  return { limiter: new RateLimiter(100, 60_000), cache: new LruCache<TraceEvent[]>(10, 60_000), now: NOW, ...extra };
}
function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://test/api/plan", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
async function events(res: Response): Promise<TraceEvent[]> {
  return (await res.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as TraceEvent);
}

describe("POST /api/plan", () => {
  it("streams the trace as NDJSON and ends with a result", async () => {
    const res = await handlePlan(post({ input }), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const evs = await events(res);
    expect(evs[0]).toEqual({ t: "mode", mode: "offline" });
    expect(evs.some((e) => e.t === "brief")).toBe(true);
    expect(evs.some((e) => e.t === "verdict")).toBe(true);
    expect(evs[evs.length - 1].t).toBe("result");
  });

  it("returns field errors for an invalid brief", async () => {
    const res = await handlePlan(post({ input: { ...input, guests: 1 } }), deps());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.fields[0].path).toBe("input.guests");
  });

  it("refuses past dates, non-JSON, bad JSON and oversized bodies", async () => {
    expect((await handlePlan(post({ input: { ...input, date: "2026-12-01" } }), deps())).status).toBe(400);
    expect((await handlePlan(new Request("http://test", { method: "POST", body: "x", headers: { "content-type": "text/plain" } }), deps())).status).toBe(415);
    expect((await handlePlan(post("{nope"), deps())).status).toBe(400);
    expect((await handlePlan(post({ input, notes: "x".repeat(70_000) }), deps())).status).toBe(413);
    expect((await handlePlan(post("{}", { "content-length": "999999" }), deps())).status).toBe(413);
  });

  it("rate limits per client", async () => {
    process.env.TRUSTED_PROXY = "1";
    const d = deps({ limiter: new RateLimiter(1, 60_000) });
    expect((await handlePlan(post({ input }, { "x-forwarded-for": "1.1.1.1" }), d)).status).toBe(200);
    const blocked = await handlePlan(post({ input }, { "x-forwarded-for": "1.1.1.1" }), d);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect((await handlePlan(post({ input }, { "x-forwarded-for": "2.2.2.2" }), d)).status).toBe(200);
    delete process.env.TRUSTED_PROXY;
  });

  it("applies a global cap across all callers", async () => {
    const d = deps({ globalLimiter: new RateLimiter(1, 60_000) });
    expect((await handlePlan(post({ input }, { "x-forwarded-for": "3.3.3.3" }), d)).status).toBe(200);
    expect((await handlePlan(post({ input }, { "x-forwarded-for": "4.4.4.4" }), d)).status).toBe(429);
  });

  it("replays identical requests from cache without calling the model or spending the live budget", async () => {
    let calls = 0;
    const model: AgentModel = {
      name: "fake",
      enrichBrief: async () => (calls++, null),
      work: async () => null,
      critique: async () => [],
    };
    const liveBudget = new RateLimiter(1, 3_600_000);
    const d = deps({ model, liveBudget });
    const first = await events(await handlePlan(post({ input }), d));
    expect(calls).toBe(1);
    const second = await events(await handlePlan(post({ input }), d));
    expect(calls).toBe(1);
    expect(second).toEqual(first);
    // The single live run of the hour was spent once; a new brief now runs on the rules engine.
    const third = await events(await handlePlan(post({ input: { ...input, guests: 41 } }), d));
    expect(third[0]).toEqual({ t: "mode", mode: "offline" });
  });

  it("re-plans after a curveball", async () => {
    const first = await events(await handlePlan(post({ input }), deps()));
    const result = first.find((e) => e.t === "result");
    if (result?.t !== "result") throw new Error("no result");
    const { budget, schedule, checklist } = result.result;
    const res = await handlePlan(
      post({ input: result.result.input, curveball: { kind: "addGuests", count: 15 }, previous: { budget, schedule, checklist } }),
      deps(),
    );
    const evs = await events(res);
    const last = evs[evs.length - 1];
    expect(last.t === "result" && last.result.input.guests).toBe(55);
    expect(last.t === "result" && last.result.changeNote).toContain("15 more guests");
  });
});
