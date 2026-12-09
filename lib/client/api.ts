import type { Curveball } from "../agents/mastermind";
import type { EventInputDraft, PlanResult, TraceEvent } from "../domain";
import { todayIso } from "../tools/dates";
import { readNdjson } from "./runState";

/** What the browser sends to POST /api/plan. `previous` is required with a curveball. */
export interface PlanRequestBody {
  input: EventInputDraft;
  curveball?: Curveball;
  previous?: Pick<PlanResult, "budget" | "schedule" | "checklist">;
}

export type StreamOutcome =
  | { ok: true }
  /** Refused before the run started: `fields` maps a path like "input.date" to a message for that field. */
  | { ok: false; kind: "invalid" | "busy" | "network"; error: string; fields: Record<string, string> }
  | { ok: false; kind: "aborted"; error: ""; fields: Record<string, string> };

/** The person's own calendar day, so deadlines do not shift with the server's time zone. */
export function localToday(now: Date = new Date()): string {
  return todayIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/**
 * Starts a planning run and feeds every streamed event to `onEvent` in order
 * (fold them with `reduceRun`). Resolves when the stream ends. A refusal
 * before the run (bad field, rate limit) comes back as `ok: false` with
 * readable messages; an error during the run arrives as a `{ t: "error" }` event.
 */
export async function streamPlan(body: PlanRequestBody, onEvent: (ev: TraceEvent) => void, signal?: AbortSignal): Promise<StreamOutcome> {
  let res: Response;
  try {
    res = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, today: localToday() }),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") return { ok: false, kind: "aborted", error: "", fields: {} };
    return { ok: false, kind: "network", error: "Could not reach the planner. Check the connection and try again.", fields: {} };
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: { path: string; message: string }[] };
    const fields: Record<string, string> = {};
    for (const f of data.fields ?? []) fields[f.path] = f.message;
    return {
      ok: false,
      kind: res.status === 429 ? "busy" : "invalid",
      error: data.error ?? "The planner could not start. Check the brief and try again.",
      fields,
    };
  }
  try {
    for await (const ev of readNdjson(res.body)) onEvent(ev);
    return { ok: true };
  } catch (err) {
    if ((err as Error).name === "AbortError") return { ok: false, kind: "aborted", error: "", fields: {} };
    onEvent({ t: "error", message: "The connection dropped while the agents were working. Your brief is still in the form; run it again." });
    return { ok: true };
  }
}

/** Body for a curveball or a "Needs your decision" option, built from the current result. */
export function changeRequest(result: PlanResult, curveball: Curveball): PlanRequestBody {
  return { input: result.input, curveball, previous: { budget: result.budget, schedule: result.schedule, checklist: result.checklist } };
}
