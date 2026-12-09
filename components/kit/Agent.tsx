import type { ReactNode } from "react";

export type AgentId = "mastermind" | "workhorse" | "devil";

export const AGENT: Record<AgentId, { name: string; role: string }> = {
  mastermind: { name: "Mastermind", role: "Splits the event into parts and decides who does what" },
  workhorse: { name: "Workhorse", role: "Does each part with tools: sums, times, dates" },
  devil: { name: "Devil's Advocate", role: "Checks every number and sends weak parts back" },
};

/**
 * Three tools on the fitter's bench, drawn on one 2 px stroke with the same small round:
 * Mastermind the plan board split into three parts, Workhorse the tape measure that does the measuring,
 * Devil's Advocate the set square that checks whether a cut is true.
 */
export function AgentSign({ agent, className }: { agent: AgentId; className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      className={className}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {agent === "mastermind" && (
        <>
          <rect x="4" y="6" width="28" height="24" rx="2" />
          <path d="M13.5 6v24M22.5 6v24" />
          <path d="M7 11h3.5M16.5 11h3M25.5 11h3.5M7 15h3.5M16.5 15h3" />
        </>
      )}
      {agent === "workhorse" && (
        <>
          <rect x="3" y="8" width="20" height="20" rx="4" />
          <circle cx="13" cy="18" r="4" />
          <path d="M23 22h10v5H23" />
          <path d="M27 22v2.5M30 22v2.5" />
        </>
      )}
      {agent === "devil" && (
        <>
          <path d="M5 5v26h26Z" />
          <path d="M11 17v8h8Z" />
          <path d="M5 10h3M5 15h3M5 20h3M10 31v-3M15 31v-3" />
        </>
      )}
    </svg>
  );
}

/** Agent with its sign, name and one-line role. `live` lights the sign in the accent: this agent is working now. */
export function Agent({ agent, live, showRole = true }: { agent: AgentId; live?: boolean; showRole?: boolean }) {
  return (
    <div className={`agent${live ? " agent--live" : ""}`}>
      <AgentSign agent={agent} className="agent__sign" />
      <div>
        <div className="agent__name">
          {AGENT[agent].name}
          {live && <span className="sr-only"> is working now</span>}
        </div>
        {showRole && <div className="agent__role">{AGENT[agent].role}</div>}
      </div>
    </div>
  );
}

/** One call on the desk: who said what, with the tool used if any. Render inside an <ol aria-live="polite">. */
export function DeskLine({ agent, children, tool, hold }: { agent: AgentId; children: ReactNode; tool?: string; hold?: boolean }) {
  return (
    <li className={`deskline${hold ? " deskline--hold" : ""}`}>
      <AgentSign agent={agent} className="deskline__sign" />
      <div>
        <div className="deskline__who">{AGENT[agent].name}</div>
        <p className="deskline__text">{children}</p>
        {tool && <p className="deskline__tool">Used {tool}</p>}
      </div>
    </li>
  );
}
