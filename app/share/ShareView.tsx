"use client";

import { useEffect, useState } from "react";
import { AGENT, AgentSign, Brand, Page, callFor, type PageState } from "@/components/kit";
import { PlanSheet } from "@/components/result";
import { streamPlan } from "@/lib/client/api";
import { decodeBrief } from "@/lib/client/runState";
import { EventInputSchema, type AgentName, type ItemId, type ItemState, type PlanResult } from "@/lib/domain";
import "@/components/result/result.css";

type Items = Partial<Record<ItemId, ItemState>>;
type View =
  | { kind: "reading" }
  | { kind: "running"; agent: AgentName; line: string; items: Items }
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

const BOARDS: { id: ItemId; title: string; waiting: string }[] = [
  { id: "budget", title: "Budget", waiting: "Every line, laid against the budget." },
  { id: "schedule", title: "The day", waiting: "The day by the clock, then run minute by minute." },
  { id: "checklist", title: "Checklist", waiting: "Every task dated from today." },
];

const WORD: Record<PageState, string> = {
  queued: "Waits for its turn.",
  drafting: "Workhorse is writing it.",
  standby: "Devil's Advocate is checking it.",
  hold: "Sent back, being redone.",
  go: "Approved.",
  yours: "Needs a decision.",
};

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
    let items: Items = {};
    let agent: AgentName = "mastermind";
    let line = "Reading the brief from the link.";
    setView({ kind: "running", agent, line, items });
    let result: PlanResult | undefined;
    let failed = "";
    streamPlan(
      { input },
      (ev) => {
        if (ev.t === "item") items = { ...items, [ev.id]: ev.state };
        if (ev.t === "log") {
          agent = ev.agent;
          line = ev.text;
        }
        if (ev.t === "result") result = ev.result;
        if (ev.t === "error") failed = ev.message;
        if (ev.t === "item" || ev.t === "log") setView({ kind: "running", agent, line, items });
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
        <a className="btn btn--secondary" href="/plan">
          Plan your own event
        </a>
      </header>
      <main id="main" className="rs-share__main">
        <h1 className="sr-only">Shared event plan</h1>
        {view.kind === "done" && <PlanSheet result={view.result} />}
        {(view.kind === "reading" || view.kind === "running") && (
          <section className="rs-wait" aria-live="polite" aria-busy="true" aria-labelledby="rs-wait-h">
            <div className="rs-wait__text">
              <h2 id="rs-wait-h" className="rs-wait__h display">
                Rehearsing this plan again
              </h2>
              <p className="rs-wait__p">The link carries only the brief. The three agents rebuild the plan from it now, so every date is counted from today.</p>
              {view.kind === "running" && (
                <p className="rs-wait__line">
                  <AgentSign agent={view.agent} />
                  <span>
                    <strong>{AGENT[view.agent].name}:</strong> {view.line}
                  </span>
                </p>
              )}
            </div>
            <div className="rs-wait__boards">
              {BOARDS.map((b) => {
                const now = view.kind === "running" ? view.items[b.id] : undefined;
                const state: PageState = now ? callFor(now) : "queued";
                return (
                  <Page key={b.id} title={b.title} state={state} owner={state === "standby" ? "devil" : "workhorse"}>
                    <p>{state === "queued" ? b.waiting : WORD[state]}</p>
                  </Page>
                );
              })}
            </div>
          </section>
        )}
        {view.kind === "broken" && (
          <section className="rs-wait" role="alert" aria-labelledby="rs-broken-h">
            <div className="rs-wait__text">
              <h2 id="rs-broken-h" className="rs-wait__h display">
                This plan could not open
              </h2>
              <p className="rs-wait__p">{view.message}</p>
              <p className="rs-wait__p">
                <a href="/plan">Start a plan of your own</a>, or ask for the link again.
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
