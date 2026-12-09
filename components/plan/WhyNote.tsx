import type { Why } from "@/lib/domain";
import { AGENT_NAME } from "../AgentMark";

/** "Why?" disclosure: which agent decided a line and for what reason. */
export function WhyNote({ why }: { why: Why }) {
  return (
    <details className="why">
      <summary>Why?</summary>
      <p>
        <strong>{AGENT_NAME[why.agent]}:</strong> {why.reason}
      </p>
    </details>
  );
}
