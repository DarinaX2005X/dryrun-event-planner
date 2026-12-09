import type { ReactNode } from "react";
import { AgentSign, AGENT, type AgentId } from "./Agent";

/** The reason behind any line of the plan: which agent decided it and why. Matches `why` in lib/domain.ts. */
export interface WhyLike {
  agent: AgentId;
  reason: ReactNode;
}

/**
 * "Why?" under a budget line, a block of the day or a task. A native disclosure, so it works
 * without script, with the keyboard and for a reader of the markup (the reason is in the DOM).
 * `about` names the line for screen readers: "Why? Catering".
 */
export function Reason({ why, about, label = "Why?" }: { why: WhyLike; about?: string; label?: string }) {
  return (
    <details className="reason">
      <summary>
        {label}
        {about && <span className="sr-only"> {about}</span>}
      </summary>
      <p className="reason__body">
        <AgentSign agent={why.agent} />
        <span>
          <span className="reason__who">{AGENT[why.agent].name}: </span>
          {why.reason}
        </span>
      </p>
    </details>
  );
}
