import { describe, expect, it } from "vitest";
import { createOpenRouterModel } from "@/lib/llm/agents";
import { runToResult } from "@/lib/agents/orchestrator";
import { TODAY, brief } from "../support/fixtures";

/** A fake OpenRouter that answers each agent by its system prompt, and records what it was asked. */
function fakeOpenRouter(replies: Record<string, unknown[]>) {
  const asked: { agent: string; user: string }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { messages: { role: string; content: string }[] };
    const system = body.messages[0].content;
    const agent = system.startsWith("You are Mastermind")
      ? "mastermind"
      : system.includes("day-of staff and logistics")
        ? "day"
        : system.includes("budget split")
          ? "budget"
          : system.includes("run of show")
            ? "schedule"
            : system.includes("checklist")
              ? "checklist"
              : "devil";
    asked.push({ agent, user: body.messages[1].content });
    const queue = replies[agent] ?? [];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply ?? {}) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, asked };
}

const cfg = { apiKey: "k", model: "vendor/test-model", timeoutMs: 1000, maxTokens: 500 };

describe("model-backed agents", () => {
  it("turn model proposals into exact numbers with the tools and pass fix requests back", async () => {
    const { fetcher, asked } = fakeOpenRouter({
      mastermind: [{ summary: "Book early.", decisions: [{ topic: "Venue", text: "Look near transit." }] }],
      budget: [
        // First proposal starves the food line; the second one fixes it.
        {
          lines: [
            { category: "venue", weight: 45 },
            { category: "decor", weight: 25 },
            { category: "photo", weight: 25 },
            { category: "catering", weight: 5 },
          ],
        },
        {
          lines: [
            { category: "venue", weight: 30 },
            { category: "catering", weight: 50 },
            { category: "decor", weight: 10 },
            { category: "contingency", weight: 10 },
          ],
        },
      ],
      schedule: [
        {
          blocks: [
            { title: "Welcome", minutes: 30, kind: "guests", owner: "Host" },
            { title: "Dinner", minutes: 90, kind: "meal", owner: "Caterer" },
            { title: "Party", minutes: 120, kind: "program", owner: "DJ" },
          ],
        },
      ],
      checklist: [
        {
          tasks: [
            { title: "Book the venue", category: "venue", leadDays: 60, owner: "lead" },
            { title: "Book catering", category: "catering", leadDays: 30, owner: "logistics" },
            { title: "Order decor", category: "decor", leadDays: 14, owner: "program" },
            { title: "Pay balances", category: "general", leadDays: 2, owner: "finance" },
          ],
        },
      ],
      devil: [{ issues: [] }],
    });
    const model = createOpenRouterModel(cfg, fetcher);
    const input = brief({ eventType: "birthday", budget: 5000, guests: 60 });
    const { result, trace } = await runToResult(input, { today: TODAY, model });

    expect(model.name).toBe("test-model");
    expect(result.brief.summary).toBe("Book early.");
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(5000);
    expect(result.schedule.blocks.map((b) => b.title)).toEqual(["Setup and vendor arrival", "Welcome", "Dinner", "Party", "Wrap-up and load out"]);
    expect(result.schedule.blocks[1].start).toBe("16:00");
    expect(result.checklist.tasks.find((t) => t.title === "Book the venue")?.owner).toBe("Host");
    const budgetVerdicts = trace.flatMap((e) => (e.t === "verdict" && e.verdict.itemId === "budget" ? [e.verdict.outcome] : []));
    expect(budgetVerdicts[0]).toBe("sent_back");
    const revision = asked.filter((a) => a.agent === "budget")[1];
    expect(revision.user).toContain("Devil's Advocate sent your previous draft back");
    expect(revision.user).toContain("Food money per guest is too low");
  });

  it("lets the model adjust the day-of staff from the rules proposal; code clamps the counts and the day run checks them", async () => {
    const replies = (day: unknown) =>
      fakeOpenRouter({ mastermind: [{ summary: "s", decisions: [] }], budget: [{}], schedule: [{}], checklist: [{}], devil: [{ issues: [] }], day: [day] });
    const input = brief({ guests: 120, budget: 30000 });
    const rules = await runToResult(input, { today: TODAY });

    const more = replies({
      staffing: { bartenders: 5 },
      logistics: { coatCheck: 4 },
      reason: "Winter wedding with an open bar: one more bartender and coat staff.",
    });
    const { result, trace } = await runToResult(input, { today: TODAY, model: createOpenRouterModel(cfg, more.fetcher) });
    const asked = more.asked.find((a) => a.agent === "day")!.user;
    expect(asked).toContain(`"bartenders":${rules.result.dayRun.first.staffing.bartenders}`);
    expect(result.dayRun.first.staffing.bartenders).toBe(5);
    expect(result.dayRun.first.logistics.coatCheck).toBe(4);
    // Counts the model left out stay as the rules planned them.
    expect(result.dayRun.first.staffing.servers).toBe(rules.result.dayRun.first.staffing.servers);
    expect(result.dayRun.first.staffing.why.reason).toContain("Winter wedding");
    expect(trace.some((e) => e.t === "log" && e.tool === "test-model + Staffing planner")).toBe(true);

    const huge = replies({ staffing: { bartenders: 20_000, servers: 0 }, reason: "" });
    const clamped = (await runToResult(input, { today: TODAY, model: createOpenRouterModel(cfg, huge.fetcher) })).result.dayRun.first.staffing;
    expect(clamped.bartenders).toBe(120 * 4);
    expect(clamped.servers).toBe(1);

    const broken = replies({ staffing: { bartenders: "lots" } });
    const fallback = await runToResult(input, { today: TODAY, model: createOpenRouterModel(cfg, broken.fetcher) });
    expect(fallback.result.dayRun.first.staffing).toEqual(rules.result.dayRun.first.staffing);
    expect(fallback.trace.some((e) => e.t === "log" && e.tool === "Staffing planner")).toBe(true);
  });

  it("falls back to the rules engine when the model returns nonsense", async () => {
    const { fetcher } = fakeOpenRouter({ mastermind: [{ nope: true }], budget: [{ lines: "x" }], schedule: [{}], checklist: [{}], devil: [{ issues: "bad" }] });
    const { result, trace } = await runToResult(brief(), { today: TODAY, model: createOpenRouterModel(cfg, fetcher) });
    expect(result.budget.lines.reduce((s, l) => s + l.amount, 0)).toBe(20000);
    expect(trace.some((e) => e.t === "log" && e.text.includes("rules engine took over"))).toBe(true);
  });
});

describe("re-plans as edit lists", () => {
  it("applies remove, update and add while leaving everything else untouched", async () => {
    const { applyPatch } = await import("@/lib/llm/agents");
    const items = [
      { title: "Welcome", minutes: 30 },
      { title: "Dinner", minutes: 90 },
      { title: "Party", minutes: 120 },
    ];
    const out = applyPatch(
      items,
      (b) => b.title,
      (b, v) => ({ ...b, minutes: v }),
      {
        remove: ["party"],
        update: [{ key: "Dinner", value: 60 }],
        add: [
          { title: "Tent check", minutes: 15 },
          { title: "welcome", minutes: 5 },
        ],
      },
    );
    expect(out).toEqual([
      { title: "Welcome", minutes: 30 },
      { title: "Dinner", minutes: 60 },
      { title: "Tent check", minutes: 15 },
    ]);
  });

  it("asks the model for an edit list after a curveball and keeps untouched tasks identical", async () => {
    const base = await runToResult(brief(), { today: TODAY });
    const { fetcher, asked } = fakeOpenRouter({
      mastermind: [{ summary: "Rain plan.", decisions: [] }],
      budget: [{ remove: [], update: [], add: [{ category: "weather", weight: 6 }] }],
      schedule: [{ remove: [], update: [], add: [{ title: "Weather call", minutes: 15, kind: "weather", owner: "Event lead" }] }],
      checklist: [
        {
          remove: [],
          update: [],
          add: [
            { title: "Make the weather call", category: "weather", leadDays: 2, owner: "lead" },
            { title: "Reserve a tent", category: "weather", leadDays: 10, owner: "logistics" },
          ],
        },
      ],
      devil: [{ issues: [] }],
    });
    const input = { ...base.result.input, constraints: { ...base.result.input.constraints, outdoor: true } };
    const { result } = await runToResult(input, {
      today: TODAY,
      model: createOpenRouterModel(cfg, fetcher),
      previous: base.result,
      dirty: ["budget", "schedule", "checklist"],
      changeNote: "Rain is forecast.",
    });
    expect(asked.find((a) => a.agent === "checklist")?.user).toContain("RE-PLAN");
    const before = new Map(base.result.checklist.tasks.map((t) => [t.title, t.due]));
    const kept = result.checklist.tasks.filter((t) => before.has(t.title));
    expect(kept.length).toBe(base.result.checklist.tasks.length);
    expect(kept.every((t) => before.get(t.title) === t.due)).toBe(true);
    expect(result.checklist.tasks.some((t) => t.title === "Reserve a tent")).toBe(true);
    expect(result.budget.lines.some((l) => l.category === "weather")).toBe(true);
    expect(result.schedule.blocks[0].kind).toBe("weather");
  });
});
