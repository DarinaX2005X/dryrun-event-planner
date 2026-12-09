"use client";

import { useEffect, useState } from "react";
import { AGENT, AgentSign, Brand } from "@/components/kit";
import { PlanSheet } from "@/components/result";
import { streamPlan } from "@/lib/client/api";
import { decodeBrief } from "@/lib/client/runState";
import { EventInputSchema, type AgentName, type PlanResult } from "@/lib/domain";
import "@/components/result/result.css";

type View =
  | { kind: "reading" }
  | { kind: "running"; agent: AgentName; line: string }
  | { kind: "done"; result: PlanResult }
  | { kind: "broken"; message: string };

/** Reads the brief from the link's fragment (it never reaches a server log) and rehearses the plan again. */
function readBrief(hash: string) {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("brief");
  if (!token) return null;
  try {
    const parsed = EventInputSchema.safeParse(decodeBrief(token));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function ShareView() {
  const [view, setView] = useState<View>({ kind: "reading" });

  useEffect(() => {
    const input = readBrief(window.location.hash);
    const ctrl = new AbortController();
    if (!input) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the link is read only in the browser
      setView({ kind: "broken", message: "This link does not hold a plan. It may have been cut short when it was copied." });
      return;
    }
    setView({ kind: "running", agent: "mastermind", line: "Reading the brief from the link." });
    let result: PlanResult | undefined;
    let failed = "";
    streamPlan(
      { input },
      (ev) => {
        if (ev.t === "log") setView({ kind: "running", agent: ev.agent, line: ev.text });
        if (ev.t === "result") result = ev.result;
        if (ev.t === "error") failed = ev.message;
      },
      ctrl.signal,
    ).then((out) => {
      if (!out.ok) {
        if (out.kind !== "aborted") setView({ kind: "broken", message: out.error });
        return;
      }
      if (result) setView({ kind: "done", result });
      else setView({ kind: "broken", message: failed || "The plan stopped before it finished. Reload the page to run it again." });
    });
    return () => ctrl.abort();
  }, []);

  return (
    <div className="rs-share">
      <a className="skip" href="#main">
        Skip to the plan
      </a>
      <header className="rs-share__bar">
        <Brand />
        <a className="rs-share__own" href="/plan">
          Plan your own event
        </a>
      </header>
      <main id="main" className="rs-share__main">
        <h1 className="sr-only">Shared event plan</h1>
        {view.kind === "done" && <PlanSheet result={view.result} />}
        {(view.kind === "reading" || view.kind === "running") && (
          <section className="rs-wait" aria-live="polite" aria-busy="true">
            <p className="rs-wait__h display">Rehearsing this plan again</p>
            <p className="rs-wait__text">
              The link carries only the brief. The three agents rebuild the plan from it now, so every date is counted from today.
            </p>
            {view.kind === "running" && (
              <p className="rs-wait__line">
                <AgentSign agent={view.agent} />
                <span>
                  <strong>{AGENT[view.agent].name}</strong> {view.line}
                </span>
              </p>
            )}
          </section>
        )}
        {view.kind === "broken" && (
          <section className="rs-wait" role="alert">
            <p className="rs-wait__h display">This plan could not open</p>
            <p className="rs-wait__text">{view.message}</p>
            <p className="rs-wait__text">
              <a href="/plan">Start a plan of your own</a>, or ask for the link again.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
