import type { ItemId, TraceEvent } from "../domain";
import { PlanRequestSchema, resolveToday, validateDates } from "../request";
import { applyCurveball } from "../curveballs";
import { affectedItems } from "../agents/mastermind";
import { runPipeline, type AgentModel } from "../agents/orchestrator";
import { todayIso } from "../tools/dates";
import { LruCache, RateLimiter, clientKey, readBodyLimited, sha256 } from "./guards";

export interface HandlerDeps {
  model?: AgentModel;
  limiter: RateLimiter;
  /** Cap on all requests together, so one caller cannot lock everyone out and spoofing cannot exceed it. */
  globalLimiter?: RateLimiter;
  cache: LruCache<TraceEvent[]>;
  /** Global spend guard, consumed only right before a real model run. */
  liveBudget?: RateLimiter;
  now?: () => Date;
  /** Milliseconds between streamed events when the rules engine runs (it is instant otherwise). */
  offlinePace?: number;
}

const MAX_BODY = 64 * 1024;

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });

/**
 * POST /api/plan. Validates the brief, applies an optional curveball and
 * streams the agents' trace as newline-delimited JSON. Identical requests on
 * the same day are replayed from cache instead of calling the model again.
 */
export async function handlePlan(req: Request, deps: HandlerDeps): Promise<Response> {
  const wait = Math.max(deps.globalLimiter?.check("all") ?? 0, deps.limiter.check(clientKey(req.headers)));
  if (wait > 0) {
    return json(429, { error: `Too many plans in a short time. Try again in ${wait} seconds.` }, { "Retry-After": String(wait) });
  }
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    return json(415, { error: "Send the brief as JSON." });
  }
  const raw = await readBodyLimited(req, MAX_BODY);
  if (raw === null) return json(413, { error: "The request is too large." });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "The request is not valid JSON." });
  }
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return json(400, {
      error: `${first.path.join(".") || "request"}: ${first.message}`,
      fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  const today = resolveToday(parsed.data.today, todayIso(deps.now?.() ?? new Date()));
  let input = parsed.data.input;
  let changeNote: string | undefined;
  let dirty: ItemId[] | undefined;
  if (parsed.data.curveball) {
    const applied = applyCurveball(input, parsed.data.curveball, today);
    input = applied.input;
    changeNote = applied.note;
    dirty = affectedItems(parsed.data.curveball);
  }
  const dateError = validateDates(input, today);
  if (dateError) return json(400, { error: dateError, fields: [{ path: "input.date", message: dateError }] });

  const key = await sha256(JSON.stringify({ today, mode: deps.model?.name ?? "offline", body: parsed.data }));
  const cached = deps.cache.get(key);
  // The hourly live budget is spent only on a real model run: never on rejected, invalid or cached requests.
  const model = !cached && deps.model && (!deps.liveBudget || deps.liveBudget.check("global") === 0) ? deps.model : undefined;
  const pace = model ? 0 : (deps.offlinePace ?? 0);
  const cacheable = Boolean(model) === Boolean(deps.model);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: TraceEvent) => controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
      try {
        if (cached) {
          for (const ev of cached) {
            send(ev);
            if (pace > 0 && ev.t !== "item") await new Promise((r) => setTimeout(r, Math.min(pace, 250)));
          }
        } else {
          const trace: TraceEvent[] = [];
          for await (const ev of runPipeline(input, {
            today,
            model,
            previous: parsed.data.previous,
            dirty,
            changeNote,
            pace,
          })) {
            trace.push(ev);
            send(ev);
          }
          if (cacheable) deps.cache.set(key, trace);
        }
      } catch {
        send({ t: "error", message: "The planning run stopped unexpectedly. Your brief is still in the form; run it again." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
