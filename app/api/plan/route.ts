import { handlePlan } from "@/lib/server/planHandler";
import { LruCache, RateLimiter } from "@/lib/server/guards";
import { llmConfigFromEnv } from "@/lib/llm/openrouter";
import { createOpenRouterModel } from "@/lib/llm/agents";
import type { TraceEvent } from "@/lib/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const limiter = new RateLimiter(Number(process.env.RATE_LIMIT_PER_MINUTE) || 8, 60_000);
const globalLimiter = new RateLimiter(Number(process.env.RATE_LIMIT_GLOBAL_PER_MINUTE) || 120, 60_000);
const cache = new LruCache<TraceEvent[]>(200, 6 * 60 * 60 * 1000);
/** Spend guard: past this many live runs per hour, new runs use the rules engine. */
const liveBudget = new RateLimiter(Number(process.env.LIVE_RUNS_PER_HOUR) || 150, 3_600_000);
const config = llmConfigFromEnv();
const model = config ? createOpenRouterModel(config) : undefined;

export async function POST(req: Request) {
  // Rules-engine runs are instant, so they are paced for people to follow; live runs are paced by the model.
  return handlePlan(req, { model, limiter, globalLimiter, cache, liveBudget, offlinePace: 420 });
}

export async function GET() {
  return Response.json({ mode: model ? "live" : "offline" }, { headers: { "Cache-Control": "no-store" } });
}
