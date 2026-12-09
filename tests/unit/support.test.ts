import { describe, expect, it } from "vitest";
import { LruCache, RateLimiter, clientKey, readBodyLimited } from "@/lib/server/guards";
import { diffPlans } from "@/lib/diff";
import { icsEscape, toIcs, toMarkdown } from "@/lib/export";
import { decodeBrief, encodeBrief, initialRun, readNdjson, reduceRun } from "@/lib/client/runState";
import { runToResult } from "@/lib/agents/orchestrator";
import { chatJson, extractJson } from "@/lib/llm/openrouter";
import { z } from "zod";
import { TODAY, brief } from "../support/fixtures";

describe("guards", () => {
  it("believes forwarding headers only from a configured proxy, never the leftmost entry", () => {
    const spoofed = new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.1", "x-real-ip": "8.8.8.8", "x-vercel-forwarded-for": "9.9.9.9" });
    expect(clientKey(spoofed, { VERCEL: "1" })).toBe("9.9.9.9");
    expect(clientKey(spoofed, { TRUSTED_PROXY: "1" })).toBe("10.0.0.1");
    expect(clientKey(spoofed, { TRUSTED_PROXY: "1", TRUSTED_PROXY_HEADER: "x-real-ip" })).toBe("8.8.8.8");
    expect(clientKey(spoofed, {})).toBe("10.0.0.1");
    expect(clientKey(new Headers(), {})).toBe("anonymous");
  });
  it("stops reading a body past the limit", async () => {
    const big = new Request("http://t", { method: "POST", body: "x".repeat(2000) });
    expect(await readBodyLimited(big, 1000)).toBeNull();
    const small = new Request("http://t", { method: "POST", body: "hello" });
    expect(await readBodyLimited(small, 1000)).toBe("hello");
  });
  it("rate limiter frees slots after the window", () => {
    const r = new RateLimiter(2, 1000);
    expect(r.check("a", 0)).toBe(0);
    expect(r.check("a", 10)).toBe(0);
    expect(r.check("a", 20)).toBeGreaterThan(0);
    expect(r.check("a", 1500)).toBe(0);
  });
  it("cache evicts the oldest and expires entries", () => {
    const c = new LruCache<number>(2, 100);
    c.set("a", 1, 0);
    c.set("b", 2, 0);
    c.get("a", 1);
    c.set("c", 3, 2);
    expect(c.get("b", 3)).toBeUndefined();
    expect(c.get("a", 3)).toBe(1);
    expect(c.get("a", 500)).toBeUndefined();
  });
});

describe("exports and diff", async () => {
  const { result } = await runToResult(brief({ title: "Ana, Ben; party" }), { today: TODAY });
  it("writes a valid calendar with escaped text and every deadline", () => {
    const ics = toIcs(result, "2026-12-09T10:00:00.000Z");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain(String.raw`SUMMARY:Ana\, Ben\; party`);
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(result.checklist.tasks.length + 1);
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
    expect(icsEscape("a\nb")).toBe("a\\nb");
  });
  it("writes Markdown with all three parts", () => {
    const md = toMarkdown(result);
    expect(md).toContain("## Schedule");
    expect(md).toContain("## Budget");
    expect(md).toContain("## Checklist");
  });
  it("describes changes between plan versions", async () => {
    const lean = await runToResult(brief({ budget: 9000 }), { today: TODAY });
    const changes = diffPlans(lean.result.firstDrafts, lean.result, "USD");
    expect(changes.some((c) => c.item === "budget" && c.kind === "changed" && c.text.startsWith("Food and drinks"))).toBe(true);
    expect(diffPlans(result, result, "USD")).toEqual([]);
  });
});

describe("client run state", () => {
  it("folds a streamed trace into board states, lines and the result", async () => {
    const { trace } = await runToResult(brief({ budget: 9000 }), { today: TODAY });
    const s = trace.reduce(reduceRun, { ...initialRun, status: "running" as const });
    expect(s.status).toBe("done");
    expect(s.states.budget?.state).toBe("approved");
    expect(s.lines.some((l) => l.verdict?.outcome === "sent_back" && l.text.startsWith("Sent the budget split back"))).toBe(true);
  });
  it("reads NDJSON split across chunks", async () => {
    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('{"t":"mode","mo'));
        c.enqueue(enc.encode('de":"offline"}\n{"t":"error","message":"x"}'));
        c.close();
      },
    });
    const out = [];
    for await (const e of readNdjson(stream)) out.push(e);
    expect(out).toEqual([
      { t: "mode", mode: "offline" },
      { t: "error", message: "x" },
    ]);
  });
  it("round-trips a brief through a share token, including non-Latin text", () => {
    const b = brief({ city: "Алматы", notes: "Café ☕" });
    expect(decodeBrief(encodeBrief(b))).toEqual(b);
    expect(encodeBrief(b)).toMatch(/^[\w-]+$/);
  });
});

describe("OpenRouter client", () => {
  const cfg = { apiKey: "test", model: "m", timeoutMs: 1000, maxTokens: 100 };
  it("extracts JSON from fenced replies", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson("no json")).toThrow();
  });
  it("retries once on an invalid reply, then validates", async () => {
    let n = 0;
    const fetcher = (async () => {
      n++;
      const content = n === 1 ? "garbage" : '{"ok":true}';
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await chatJson(cfg, "s", "u", z.object({ ok: z.boolean() }), fetcher)).toEqual({ ok: true });
    expect(n).toBe(2);
  });
  it("gives up after two failures", async () => {
    const fetcher = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
    await expect(chatJson(cfg, "s", "u", z.object({}), fetcher)).rejects.toThrow("HTTP 500");
  });
});

describe("content security policy", async () => {
  const { buildCsp, API_CSP } = await import("@/lib/server/csp");
  it("allows scripts only by nonce in production", () => {
    const csp = buildCsp("abc", false);
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(buildCsp("abc", true)).toContain("'unsafe-eval'");
    expect(API_CSP).toBe("default-src 'none'; frame-ancestors 'none'");
  });
});

describe("samples and configuration", async () => {
  const { SAMPLES } = await import("@/lib/samples");
  const { EventInputSchema } = await import("@/lib/domain");
  const { llmConfigFromEnv } = await import("@/lib/llm/openrouter");
  it("every one-click sample is a valid brief that plans cleanly or asks the user", async () => {
    for (const s of SAMPLES) {
      const input = EventInputSchema.parse(s.build(TODAY));
      const { result } = await runToResult(input, { today: TODAY });
      expect(result.budget.lines.reduce((sum, l) => sum + l.amount, 0)).toBe(input.budget);
      // Only blockers the user has to settle (money) may stay open.
      expect(result.openIssues.filter((i) => i.severity === "blocker").every((i) => i.checkId === "budget.essentials" || i.checkId === "day.staffCost")).toBe(
        true,
      );
    }
  });
  it("reads the model settings from the environment, with safe defaults", () => {
    expect(llmConfigFromEnv({})).toBeNull();
    expect(llmConfigFromEnv({ OPENROUTER_API_KEY: "  " })).toBeNull();
    const cfg = llmConfigFromEnv({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "a/b", LLM_TIMEOUT_MS: "5000" });
    expect(cfg).toEqual({ apiKey: "k", model: "a/b", timeoutMs: 5000, maxTokens: 1800 });
  });
});
