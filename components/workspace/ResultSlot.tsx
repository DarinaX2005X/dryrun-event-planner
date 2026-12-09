"use client";

import { Button, Call } from "@/components/kit";
import type { PlanResult } from "@/lib/domain";

/**
 * Where the finished plan stands on the working screen. The plan sheet itself is the result
 * component (components/result); until it lands here this shows the verdict on the plan.
 */
export function ResultSlot({ result, onEdit }: { result: PlanResult; onEdit: () => void }) {
  const blockers = result.openIssues.filter((i) => i.severity === "blocker").length;
  const risks = result.openIssues.length - blockers;
  return (
    <section className="ws-result" aria-labelledby="result-title">
      <h2 className="ws-title display" id="result-title">
        {result.escalations.length ? "The plan waits for your decision" : "Your plan is checked and ready"}
      </h2>
      <Call
        kind={blockers || result.escalations.length ? "yours" : "go"}
        word={`Plan health ${result.health} of 100 after ${result.rounds} review round${result.rounds > 1 ? "s" : ""}${risks ? `, ${risks} risk${risks > 1 ? "s" : ""} to watch` : ""}`}
      />
      <div className="ws-actions">
        <Button variant="secondary" onClick={onEdit}>
          Change the brief
        </Button>
      </div>
    </section>
  );
}
