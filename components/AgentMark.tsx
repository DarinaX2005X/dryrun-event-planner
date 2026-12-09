import type { AgentName } from "@/lib/domain";

export const AGENT_NAME: Record<AgentName, string> = {
  mastermind: "Mastermind",
  workhorse: "Workhorse",
  devil: "Devil's Advocate",
};

/** Small drawn marks: a task graph, a wrench and a red pen. */
export function AgentMark({ agent, size = 32 }: { agent: AgentName; size?: number }) {
  return (
    <span className={`mark mark-${agent}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62}>
        {agent === "mastermind" && (
          <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M8 8l8 8M24 8l-8 8M16 16v8" />
            <circle cx="8" cy="7" r="3.2" fill="currentColor" />
            <circle cx="24" cy="7" r="3.2" fill="currentColor" />
            <circle cx="16" cy="16" r="3.2" fill="currentColor" />
            <circle cx="16" cy="26" r="3.2" fill="currentColor" />
          </g>
        )}
        {agent === "workhorse" && (
          <path
            d="M21.5 4.5a6.5 6.5 0 0 0-6.2 8.4L5 23.2a2.6 2.6 0 0 0 3.7 3.7L19 16.7a6.5 6.5 0 0 0 8.4-6.2l-3.9 3.1-3.6-1-1-3.6z"
            fill="currentColor"
          />
        )}
        {agent === "devil" && (
          <g fill="currentColor">
            <path d="M22.6 3.4l6 6L12 26l-7.6 1.6L6 20z" />
            <path d="M4.4 27.6L6 20l6 6z" opacity=".55" />
          </g>
        )}
      </svg>
    </span>
  );
}
