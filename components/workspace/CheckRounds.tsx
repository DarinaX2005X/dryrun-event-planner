import { AgentSign, Call } from "@/components/kit";
import type { ItemId, PlanResult, Verdict } from "@/lib/domain";
import { PART_NAME } from "./PlanPages";

const PARTS: ItemId[] = ["budget", "schedule", "checklist"];

function word(v: Verdict): { kind: "hold" | "go" | "yours"; text: string } {
  if (v.outcome === "sent_back") return { kind: "hold", text: `Check ${v.round}: sent back` };
  if (v.outcome === "escalated") return { kind: "yours", text: `Check ${v.round}: left to you` };
  return { kind: "go", text: `Check ${v.round}: approved` };
}

/**
 * Under a finished plan, what the sheet above does not show: each round of Devil's Advocate's checks per part,
 * what a return was about in numbers, and which check approved it. The parts themselves stay on the sheet.
 */
export function CheckRounds({ result }: { result: PlanResult }) {
  return (
    <section className="ws-rounds" aria-labelledby="rounds-title">
      <h3 className="ws-h3" id="rounds-title">
        Rounds of checks
      </h3>
      <div className="ws-rounds__parts">
        {PARTS.map((id) => {
          const rounds = result.verdicts.filter((v) => v.itemId === id).sort((a, b) => a.round - b.round);
          return (
            <div className="ws-rounds__part" key={id}>
              <h4 className="ws-rounds__name">{PART_NAME[id]}</h4>
              {rounds.length ? (
                <ol className="ws-rounds__list">
                  {rounds.map((v) => {
                    const w = word(v);
                    const shown = v.outcome === "approved" ? [] : v.issues.filter((i) => i.severity === "blocker");
                    return (
                      <li key={v.round} className="ws-rounds__round">
                        <Call kind={w.kind} word={w.text} />
                        {shown.map((i) => (
                          <div key={i.checkId + i.title} className="ws-rounds__issue">
                            <p className="ws-rounds__title">{i.title}</p>
                            <p className="ws-rounds__evidence">{i.evidence}</p>
                          </div>
                        ))}
                        {v.outcome === "approved" && v.issues.length > 0 && (
                          <p className="ws-rounds__evidence">
                            {v.issues.length} thing{v.issues.length > 1 ? "s" : ""} worth watching, listed in the plan above.
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="ws-rounds__evidence">Kept from the plan before the change.</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="pline__by">
        <AgentSign agent="devil" />
        Devil&apos;s Advocate checks every part; a part sent back goes to Workhorse and is checked again.
      </p>
    </section>
  );
}
