import type { AgentName, Brief, DayRun, DayVerdict, Draft, Escalation, ItemId, ItemState, PlanResult, TraceEvent, Verdict } from "../domain";

export interface LogLine {
  id: number;
  agent: AgentName;
  round: number;
  itemId?: ItemId;
  text: string;
  tool?: string;
  verdict?: Verdict;
  dayVerdict?: DayVerdict;
}

export interface RunState {
  status: "idle" | "running" | "done" | "error";
  mode?: "live" | "offline";
  model?: string;
  brief?: Brief;
  states: Partial<Record<ItemId, { state: ItemState; round: number }>>;
  lines: LogLine[];
  escalations: Escalation[];
  /** Latest Workhorse draft per item, shown while the review is still running. */
  drafts: Partial<Record<ItemId, { round: number; draft: Draft }>>;
  /** Every simulated day in order: [0] is the first run on the approved plan, the last is the current one. */
  dayRuns: DayRun[];
  dayVerdicts: DayVerdict[];
  result?: PlanResult;
  error?: string;
}

export const initialRun: RunState = { status: "idle", states: {}, lines: [], escalations: [], drafts: {}, dayRuns: [], dayVerdicts: [] };

/** Folds one streamed trace event into the UI state. Pure, so it is easy to test. */
export function reduceRun(state: RunState, ev: TraceEvent): RunState {
  switch (ev.t) {
    case "mode":
      return { ...state, mode: ev.mode, model: ev.model };
    case "brief": {
      const states: RunState["states"] = {};
      for (const item of ev.brief.items) states[item.id] = { state: item.state, round: 0 };
      return { ...state, brief: ev.brief, states };
    }
    case "item":
      return { ...state, states: { ...state.states, [ev.id]: { state: ev.state, round: ev.round } } };
    case "log":
      return {
        ...state,
        lines: [...state.lines, { id: state.lines.length, agent: ev.agent, round: ev.round, itemId: ev.itemId, text: ev.text, tool: ev.tool }],
      };
    case "verdict":
      return {
        ...state,
        lines: [
          ...state.lines,
          { id: state.lines.length, agent: "devil", round: ev.verdict.round, itemId: ev.verdict.itemId, text: verdictText(ev.verdict), verdict: ev.verdict },
        ],
      };
    case "draft":
      return { ...state, drafts: { ...state.drafts, [ev.itemId]: { round: ev.round, draft: ev.draft } } };
    case "escalation":
      return { ...state, escalations: [...state.escalations, ev.escalation] };
    case "dayrun":
      return { ...state, dayRuns: [...state.dayRuns, ev.run] };
    case "dayverdict":
      return {
        ...state,
        dayVerdicts: [...state.dayVerdicts, ev.verdict],
        lines: [
          ...state.lines,
          { id: state.lines.length, agent: "devil", round: ev.verdict.round, itemId: "schedule", text: dayVerdictText(ev.verdict), dayVerdict: ev.verdict },
        ],
      };
    case "result":
      return { ...state, status: "done", result: ev.result };
    case "error":
      return { ...state, status: "error", error: ev.message };
  }
}

const ITEM_NAME: Record<ItemId, string> = { budget: "budget split", schedule: "run of show", checklist: "checklist" };

export function verdictText(v: Verdict): string {
  const blockers = v.issues.filter((i) => i.severity === "blocker");
  const warnings = v.issues.filter((i) => i.severity === "warning");
  const name = ITEM_NAME[v.itemId];
  if (v.outcome === "approved") {
    return warnings.length
      ? `Approved the ${name} with ${warnings.length} risk${warnings.length > 1 ? "s" : ""} noted.`
      : `Approved the ${name}. Every check passes.`;
  }
  if (v.outcome === "escalated") return `Cannot approve the ${name}. This needs your decision.`;
  return `Sent the ${name} back with ${blockers.length} fix request${blockers.length > 1 ? "s" : ""}.`;
}

export function dayVerdictText(v: DayVerdict): string {
  const blockers = v.issues.filter((i) => i.severity === "blocker").length;
  const warnings = v.issues.filter((i) => i.severity === "warning").length;
  if (v.outcome === "approved") {
    return warnings ? `The day holds, with ${warnings} risk${warnings > 1 ? "s" : ""} to watch.` : "The day holds from doors to load-out. Nothing breaks.";
  }
  if (v.outcome === "escalated") return `The day still breaks in ${blockers} place${blockers > 1 ? "s" : ""} after ${v.round} runs. This needs your decision.`;
  return `The day breaks in ${blockers} place${blockers > 1 ? "s" : ""}. Sent the run of show back with the numbers.`;
}

/** Reads a newline-delimited JSON stream and yields parsed events. */
export async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<TraceEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield JSON.parse(line) as TraceEvent;
    }
    if (done) break;
  }
  if (buffer.trim()) yield JSON.parse(buffer) as TraceEvent;
}

/** Share links carry only the brief, encoded in the URL fragment so it never reaches a server log. */
export function encodeBrief(input: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBrief(token: string): unknown {
  const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
