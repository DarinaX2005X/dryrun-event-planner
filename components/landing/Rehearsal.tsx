import { Agent, DeskLine, Ledger, Page, money, type LedgerLine } from "@/components/kit";
import { Reveal } from "./Reveal";
import { amountIn, type Rehearsal as R } from "./story";

/**
 * How it works, shown as the work itself: the agents' desk with their real calls on the left,
 * the budget page on the stage on the right, first sent back with its numbers, then revised on blue paper.
 */
export function Rehearsal({ r }: { r: R }) {
  const { logs, budgetReturn, result, currency, budget } = r;
  const firstBudget = r.firstBudget ?? result.budget;
  const brief = logs.find((l) => l.agent === "mastermind");
  const drafted = logs.find((l) => l.agent === "workhorse" && /budget lines/.test(l.text) && /^First draft/.test(l.text));
  const revised = logs.find((l) => l.agent === "workhorse" && /budget lines/.test(l.text) && /^Revised/.test(l.text));
  const blockers = budgetReturn.filter((i) => i.severity === "blocker");
  const thin = budgetReturn.find((i) => i.checkId === "budget.contingency");

  const firstAmount = (cat: string) => firstBudget.lines.filter((l) => l.category === cat).reduce((s, l) => s + l.amount, 0);
  const need = thin ? amountIn(thin.fix) : undefined;
  const firstLines: LedgerLine[] = firstBudget.lines.map((l) => ({ key: l.category, label: l.label, amount: l.amount }));
  if (thin && need !== undefined) {
    // The held line opens on the contingency: the draft's figure against the least that holds.
    const mine = firstAmount("contingency");
    const check = { mine, need, format: (n: number) => money(n, currency).replace(/\.00$/, ""), evidence: thin.evidence, fix: thin.fix, round: 1 };
    const line = firstLines.find((l) => l.key === "contingency");
    if (line) line.check = check;
    else firstLines.push({ key: "contingency", label: "Contingency", amount: mine, check });
  }
  const finalLines: LedgerLine[] = result.budget.lines.map((l) => {
    const before = firstAmount(l.category);
    return { key: l.category, label: l.label, amount: l.amount, was: before !== l.amount ? before : undefined };
  });
  const budgetRound = result.verdicts.filter((v) => v.itemId === "budget").length;

  return (
    <section className="lp-how" id="how" aria-labelledby="lp-how-h">
      <div className="lp-how__head">
        <h2 className="lp-h2" id="lp-how-h">
          Three agents write your plan and check each other&apos;s numbers
        </h2>
        <p className="lp-text">
          Mastermind splits the event into the budget, the day and the checklist. Workhorse drafts each part with tools that count exact sums, times and dates.
          Devil&apos;s Advocate checks every draft against rules and sends weak parts back with the numbers that prove the problem, until the part holds.
        </p>
      </div>

      <div className="lp-how__scene">
        <aside className="desk lp-desk" aria-label="The agents at work on the sample">
          <div className="lp-desk__inner">
            <div className="lp-desk__agents">
              <Agent agent="mastermind" />
              <Agent agent="workhorse" />
              <Agent agent="devil" />
            </div>
            <ol className="lp-desk__calls">
              {brief && <DeskLine agent="mastermind">{brief.text}</DeskLine>}
              {drafted && (
                <DeskLine agent="workhorse" tool={drafted.tool}>
                  {drafted.text}
                </DeskLine>
              )}
              {blockers.map((i) => (
                <DeskLine key={i.checkId} agent="devil" hold>
                  Sent the budget back. {i.title}: {i.evidence}
                </DeskLine>
              ))}
              {revised && (
                <DeskLine agent="workhorse" tool={revised.tool}>
                  {revised.text}
                </DeskLine>
              )}
            </ol>
          </div>
        </aside>

        <Reveal className="stage lp-how__stage">
          <div className="lp-sheet lp-sheet--old">
            <Page title="Budget" round={1} state="hold" owner="workhorse" headingLevel={3}>
              <Ledger lines={firstLines} budget={budget} currency={currency} caption="Budget, first draft" />
            </Page>
          </div>
          <div className="lp-sheet lp-sheet--new">
            <Page
              title="Budget"
              round={Math.max(2, budgetRound)}
              state="go"
              owner="workhorse"
              callWord={`Approved after ${budgetRound - 1 === 1 ? "1 return" : `${budgetRound - 1} returns`}`}
              headingLevel={3}
            >
              <Ledger lines={finalLines} budget={budget} currency={currency} caption="Budget, revised" />
            </Page>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
