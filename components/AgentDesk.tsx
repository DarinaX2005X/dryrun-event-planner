"use client";

import { Fragment, useEffect, useRef } from "react";
import type { ItemState, WorkItem } from "@/lib/domain";
import type { RunState } from "@/lib/client/runState";
import { AgentMark, AGENT_NAME } from "./AgentMark";

const STATE_WORD: Record<ItemState, string> = {
  queued: "Queued",
  in_progress: "Workhorse drafting",
  in_review: "In review",
  sent_back: "Sent back",
  approved: "Approved",
  escalated: "Needs you",
  unchanged: "Unchanged",
};

const STEPS: ItemState[] = ["queued", "in_progress", "in_review", "approved"];

function stepIndex(s: ItemState): number {
  if (s === "sent_back") return 2;
  if (s === "escalated") return 3;
  if (s === "unchanged") return 3;
  return STEPS.indexOf(s);
}

function ItemRow({ item, state, round, sentBack }: { item: WorkItem; state: ItemState; round: number; sentBack: number }) {
  const idx = stepIndex(state);
  return (
    <li className={`item item-${state}`}>
      <div className="item-head">
        <h4>{item.title}</h4>
        <p className="item-state">
          {STATE_WORD[state]}
          {round > 0 ? <span className="item-round">, round {round}</span> : null}
        </p>
      </div>
      <div className="track" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span key={s} className={`track-step ${i <= idx ? "on" : ""} ${state === "sent_back" && i === 2 ? "back" : ""}`} />
        ))}
      </div>
      <p className="item-meta">
        <span>Tool: {item.tool}</span>
        <span>{item.dependsOn.length ? `Waits for: ${item.dependsOn.join(", ")}` : "No dependencies"}</span>
        {sentBack > 0 ? <span className="item-back">Sent back {sentBack === 1 ? "once" : `${sentBack} times`}</span> : null}
      </p>
      <details className="accept">
        <summary>What Devil&apos;s Advocate will check</summary>
        <ul>
          {item.acceptance.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function AgentDesk({ run }: { run: RunState }) {
  const brief = run.brief;
  const deskRef = useRef<HTMLElement>(null);
  const count = run.lines.length;
  // Keep the newest message in view while the agents talk, unless the reader scrolled up.
  useEffect(() => {
    const el = deskRef.current;
    if (!el || count === 0) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 240;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [count]);
  const sentBack = (id: string) => run.lines.filter((l) => l.verdict?.itemId === id && l.verdict.outcome === "sent_back").length;

  return (
    <aside ref={deskRef} className="desk" aria-labelledby="desk-title">
      <h2 id="desk-title">The agents at work</h2>

      {brief ? (
        <section className="board" aria-labelledby="board-title">
          <div className="board-head">
            <AgentMark agent="mastermind" size={28} />
            <h3 id="board-title">Mastermind&apos;s task board</h3>
          </div>
          <ul className="items">
            {brief.items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                state={run.states[item.id]?.state ?? item.state}
                round={run.states[item.id]?.round ?? 0}
                sentBack={sentBack(item.id)}
              />
            ))}
          </ul>
        </section>
      ) : (
        <p className="desk-wait">{run.status === "error" ? run.error : "Mastermind is reading the brief."}</p>
      )}

      <section aria-labelledby="trace-title">
        <h3 id="trace-title" className="trace-title">
          Conversation
        </h3>
        <div role="log" aria-live="polite" aria-relevant="additions" aria-labelledby="trace-title">
          <ol className="trace">
            {run.lines.map((l, idx) => (
              <Fragment key={l.id}>
                {l.round > 0 && run.lines[idx - 1]?.round !== l.round ? (
                  <li className="round-mark">
                    <span>Round {l.round}</span>
                  </li>
                ) : null}
                <li className={`line line-${l.agent} ${l.verdict ? `verdict-${l.verdict.outcome}` : ""}`}>
                  <AgentMark agent={l.agent} size={26} />
                  <div className="line-body">
                    <p className="line-who">
                      <strong>{AGENT_NAME[l.agent]}</strong>
                      {l.round > 0 ? <span>Round {l.round}</span> : null}
                    </p>
                    <p>{l.text}</p>
                    {l.tool ? <p className="line-tool">Used: {l.tool}</p> : null}
                    {l.verdict && l.verdict.issues.length > 0 ? (
                      <ul className="issues">
                        {l.verdict.issues.map((i, n) => (
                          <li key={n} className={`issue issue-${i.severity}`}>
                            <p className="issue-title">
                              <span className="issue-sev">{i.severity === "blocker" ? "Must fix" : "Risk"}</span>
                              {i.title}
                              {i.source === "llm" ? <span className="issue-src"> (model review)</span> : null}
                            </p>
                            <p className="issue-evidence">{i.evidence}</p>
                            <p className="issue-fix">Fix: {i.fix}</p>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </li>
              </Fragment>
            ))}
            {run.status === "running" ? (
              <li className="line line-pending" aria-hidden="true">
                <span className="dots">
                  <i />
                  <i />
                  <i />
                </span>
              </li>
            ) : null}
          </ol>
        </div>
      </section>
    </aside>
  );
}
