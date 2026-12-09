import type { Brief, Escalation, Issue, PlanResult } from "@/lib/domain";
import type { Curveball } from "@/lib/agents/mastermind";
import type { Change } from "@/lib/diff";
import { CURVEBALL_MENU } from "@/lib/curveballs";
import { toIcs, toMarkdown } from "@/lib/export";

/** Mastermind's reading of the brief: the context-driven decisions every agent works from. */
export function BriefReading({ brief }: { brief: Brief }) {
  return (
    <details className="reading" open>
      <summary>How Mastermind read your brief</summary>
      <dl>
        {brief.decisions.map((d) => (
          <div key={d.id}>
            <dt>{d.topic}</dt>
            <dd>{d.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** What the agents could not settle, with one-click choices that re-plan. */
export function Decisions({ escalations, busy, onDecide }: { escalations: Escalation[]; busy: boolean; onDecide: (c: Curveball) => void }) {
  if (escalations.length === 0) return null;
  return (
    <section className="decide" aria-labelledby="decide-title">
      <h3 id="decide-title">Needs your decision</h3>
      {escalations.map((e, n) => (
        <article key={n} className="decide-card">
          <h4>{e.question}</h4>
          <p>{e.detail}</p>
          {e.options.length ? (
            <div className="decide-options">
              {e.options.map((o) => (
                <button key={o.label} type="button" disabled={busy} onClick={() => onDecide({ kind: "decision", label: o.label, patch: o.patch })}>
                  {o.label}
                </button>
              ))}
            </div>
          ) : null}
        </article>
      ))}
    </section>
  );
}

export function ChangeList({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return null;
  return (
    <section className="changes" aria-labelledby="changes-title">
      <h3 id="changes-title">What changed</h3>
      <ul>
        {changes.map((c, n) => (
          <li key={n} className={`change change-${c.kind}`}>
            <span className="change-item">{c.item}</span> {c.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RiskList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return null;
  const blockers = issues.filter((i) => i.severity === "blocker");
  const risks = issues.filter((i) => i.severity === "warning");
  return (
    <section className="part risks" aria-labelledby="risks-title">
      <h3 id="risks-title">{blockers.length ? "Problems and risks left open" : "Risks to keep an eye on"}</h3>
      <ul>
        {[...blockers, ...risks].map((i, n) => (
          <li key={n} className={`risk risk-${i.severity}`}>
            <p className="risk-title">
              <span className="issue-sev">{i.severity === "blocker" ? "Unresolved" : "Risk"}</span>
              {i.title}
            </p>
            <p>{i.evidence}</p>
            <p className="risk-fix">{i.fix}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Curveballs({ busy, onThrow }: { busy: boolean; onThrow: (c: Curveball) => void }) {
  return (
    <section className="part curve" aria-labelledby="curve-title">
      <h3 id="curve-title">Throw a curveball</h3>
      <p>Change one thing and the agents re-plan only what it touches. The plan above then shows what moved.</p>
      <div className="curve-options">
        {CURVEBALL_MENU.map((c) => (
          <button key={c.label} type="button" disabled={busy} onClick={() => onThrow(c.ball)}>
            {c.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "event-plan"
  );
}

export function ExportBar({ plan, name, onShare, shareNote }: { plan: PlanResult; name: string; onShare: () => void; shareNote: string }) {
  return (
    <section className="part export" aria-labelledby="export-title">
      <h3 id="export-title">Take it with you</h3>
      <div className="export-options">
        <button type="button" onClick={() => download(`${slug(name)}.ics`, "text/calendar", toIcs(plan))}>
          Add deadlines to calendar
        </button>
        <button type="button" onClick={() => download(`${slug(name)}.md`, "text/markdown", toMarkdown(plan))}>
          Download as Markdown
        </button>
        <button type="button" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" onClick={onShare}>
          Copy share link
        </button>
      </div>
      <p className="share-note" role="status">
        {shareNote}
      </p>
    </section>
  );
}
