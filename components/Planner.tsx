"use client";

import Link from "next/link";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { PlanResult, TraceEvent } from "@/lib/domain";
import type { Curveball } from "@/lib/agents/mastermind";
import { SAMPLES } from "@/lib/samples";
import { todayIso } from "@/lib/tools/dates";
import { initialRun, readNdjson, reduceRun, decodeBrief, encodeBrief, type RunState } from "@/lib/client/runState";
import { BriefForm, toDraft, toValues, type FormValues } from "./BriefForm";
import { AgentDesk } from "./AgentDesk";
import { PlanSheet } from "./PlanSheet";
import { AgentMark } from "./AgentMark";

type Action = { type: "reset" } | { type: "event"; ev: TraceEvent } | { type: "fail"; message: string };

function reducer(state: RunState, action: Action): RunState {
  if (action.type === "reset") return { ...initialRun, status: "running" };
  if (action.type === "fail") return { ...state, status: "error", error: action.message };
  return reduceRun(state, action.ev);
}

function localToday(): string {
  const d = new Date();
  return todayIso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

export function Planner({ initialMode }: { initialMode: "live" | "offline" }) {
  const [today] = useState(() => todayIso());
  const [values, setValues] = useState<FormValues>(() => toValues(SAMPLES[0].build(todayIso())));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [run, dispatch] = useReducer(reducer, initialRun);
  const [previous, setPrevious] = useState<PlanResult | undefined>();
  const [shareNote, setShareNote] = useState("");
  const workspace = useRef<HTMLElement>(null);
  const abort = useRef<AbortController | null>(null);

  const start = useCallback(
    async (body: Record<string, unknown>, prev?: PlanResult, formValues?: FormValues) => {
      if (formValues) setValues(formValues);
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setErrors({});
      setPrevious(prev);
      dispatch({ type: "reset" });
      try {
        const res = await fetch("/api/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, today: localToday() }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: { path: string; message: string }[] };
          const fieldErrors: Record<string, string> = {};
          for (const f of data.fields ?? []) fieldErrors[f.path] = f.message;
          fieldErrors.form = data.error ?? "The planner could not start. Check the brief and try again.";
          setErrors(fieldErrors);
          dispatch({ type: "fail", message: fieldErrors.form });
          return;
        }
        for await (const ev of readNdjson(res.body)) {
          dispatch({ type: "event", ev });
          // A curveball or a decision changes the brief, so the form follows the new plan.
          if (ev.t === "result") setValues(toValues(ev.result.input));
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        dispatch({ type: "fail", message: "The connection dropped while the agents were working. Your brief is still in the form; run it again." });
      }
    },
    [],
  );

  const submit = useCallback(() => {
    const draft = toDraft(values);
    const local: Record<string, string> = {};
    if (!draft.date) local["input.date"] = "Pick a date.";
    if (!Number.isFinite(draft.budget) || draft.budget < 100) local["input.budget"] = "Enter a budget of at least 100.";
    if (!Number.isInteger(draft.guests) || draft.guests < 2) local["input.guests"] = "Enter at least 2 guests.";
    if (Object.keys(local).length) {
      setErrors({ ...local, form: "A few fields need a look before the agents can start." });
      return;
    }
    void start({ input: draft });
  }, [values, start]);

  const curveball = useCallback(
    (ball: Curveball) => {
      const r = run.result;
      if (!r) return;
      setValues(toValues(r.input));
      void start({ input: r.input, curveball: ball, previous: { budget: r.budget, schedule: r.schedule, checklist: r.checklist } }, r);
    },
    [run.result, start],
  );

  // A shared link carries the brief in the URL fragment; open it and plan straight away.
  useEffect(() => {
    const m = window.location.hash.match(/brief=([\w-]+)/);
    if (!m) return;
    let v: FormValues | undefined;
    try {
      v = toValues(decodeBrief(m[1]) as Parameters<typeof toValues>[0]);
    } catch {
      v = undefined;
    }
    if (!v) return;
    const brief = v;
    const timer = setTimeout(() => void start({ input: toDraft(brief) }, undefined, brief), 0);
    return () => clearTimeout(timer);
  }, [start]);

  // Bring the workspace into view when a run starts.
  const running = run.status === "running";
  useEffect(() => {
    if (!running) return;
    workspace.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }, [running]);

  const share = async () => {
    const r = run.result;
    if (!r) return;
    const url = `${window.location.origin}${window.location.pathname}#brief=${encodeBrief(r.input)}`;
    try {
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied. Anyone who opens it gets this brief planned again.");
    } catch {
      window.history.replaceState(null, "", url);
      setShareNote("Copy the address bar to share this brief.");
    }
  };

  const mode = run.mode ?? initialMode;
  const busy = run.status === "running";

  return (
    <>
      <header className="top">
        <div className="wrap top-inner">
          <Link className="wordmark" href="/" aria-label="Dry Run, start over">
            <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
              <rect x="6" y="4" width="20" height="25" rx="3" fill="#f3ecdd" />
              <rect x="11" y="2" width="10" height="5" rx="2" fill="#e6a43a" />
              <path d="M10 13h12M10 18h9M10 23h6" stroke="#10201c" strokeWidth="2" strokeLinecap="round" />
              <path d="M17 23l3 3 6-8" stroke="#ff6b4a" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Dry Run
          </Link>
          <p className="mode" title={mode === "live" ? "Agents run on a language model, with the rules engine as backup" : "Agents run on the built-in rules engine"}>
            <span className={`mode-dot ${mode}`} aria-hidden="true" />
            {mode === "live" ? `Live AI${run.model ? `, ${run.model}` : ""}` : "Offline engine"}
          </p>
        </div>
      </header>

      <main>
        <section className="hero wrap" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">Plan your event, then let a skeptic tear it apart before your guests do</h1>
            <p className="lede">
              Tell Dry Run what you are planning, when, for how many people and with what money. Three agents take it from there, and you can watch
              them work.
            </p>
            <ol className="cast">
              <li>
                <AgentMark agent="mastermind" />
                <div>
                  <strong>Mastermind</strong> breaks the event into a budget, a run of show and a checklist, decides what depends on what, and assigns
                  the work.
                </div>
              </li>
              <li>
                <AgentMark agent="workhorse" />
                <div>
                  <strong>Workhorse</strong> drafts each piece and uses real tools for the hard parts: an allocator for money, a schedule builder for
                  times, a calculator for deadlines.
                </div>
              </li>
              <li>
                <AgentMark agent="devil" />
                <div>
                  <strong>Devil&apos;s Advocate</strong> checks every number against the brief and sends the work back with evidence until it holds.
                </div>
              </li>
            </ol>
          </div>
          <div className="clipboard">
            <div className="clip" aria-hidden="true" />
            <BriefForm
              values={values}
              onChange={setValues}
              onSubmit={submit}
              onSample={(sid) => {
                const s = SAMPLES.find((x) => x.id === sid);
                if (s) setValues(toValues(s.build(localToday())));
                setErrors({});
              }}
              busy={busy}
              errors={errors}
              today={today}
            />
          </div>
        </section>

        <section ref={workspace} className={`workspace wrap ${run.result ? "has-plan" : ""}`} aria-label="Planning workspace" hidden={run.status === "idle"}>
          <AgentDesk run={run} />
          <PlanSheet run={run} previous={previous} onCurveball={curveball} onShare={share} shareNote={shareNote} busy={busy} />
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-inner">
          <p>
            Dry Run plans with typical market costs and lead times. Treat amounts as a starting split, then confirm quotes with real vendors.
          </p>
          <p>
            {mode === "live"
              ? "Agents run on a language model through OpenRouter. If the model fails or is slow, the rules engine finishes the job."
              : "No language model is connected here, so the agents run on the built-in rules engine. The review loop and every check work the same way."}
          </p>
        </div>
      </footer>
    </>
  );
}
