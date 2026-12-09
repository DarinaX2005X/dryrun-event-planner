import { Agent, DeskLine, Ledger, Page, PlanLine, type LedgerLine, type LineCheck } from "@/components/kit";
import { Reveal } from "./Reveal";
import { HELD_LINE, amountsIn, fills, formatDay, wholeMoney, type Landing } from "./story";

const SIDE_ROWS = 4;

/**
 * How it works, shown as the work itself at the size of the working screen and cut by the frame's right edge:
 * the agents' desk with their real calls, the budget that Devil's Advocate sent back with the line check open,
 * and the revision that passed. The text of the section stands at the left edge beside it.
 */
export function How({ data }: { data: Landing }) {
  const s = data.back ?? data.day;
  const { input, result, logs } = s;
  const cur = input.currency;
  const issues = data.back?.issues ?? [];
  const blockers = issues.filter((i) => i.severity === "blocker");
  const first = result.firstDrafts.budget ?? result.budget;
  const firstAmount = (cat: string) => first.lines.filter((l) => l.category === cat).reduce((sum, l) => sum + l.amount, 0);

  // The held line opens on Devil's Advocate's check: the draft's figure against the least that holds, both from the rule's own message.
  const lead = blockers[0] ?? issues[0];
  const heldCat = lead ? HELD_LINE[lead.checkId] : undefined;
  let check: LineCheck | undefined;
  if (lead && heldCat) {
    const said = amountsIn(lead.evidence);
    const perGuest = /per guest/.test(lead.evidence);
    const mine = said.length >= 2 ? said[0] : firstAmount(heldCat);
    const need = said.length >= 2 ? said[1] : amountsIn(lead.fix)[0];
    if (need !== undefined)
      check = {
        mine,
        need,
        format: (n) => `${wholeMoney(n, cur)}${perGuest ? " a guest" : ""}`,
        evidence: lead.evidence,
        fix: lead.fix,
        round: 1,
      };
  }
  const firstLines: LedgerLine[] = first.lines.map((l) => ({
    key: l.category,
    label: l.label,
    amount: l.amount,
    check: l.category === heldCat ? check : undefined,
  }));
  const finalLines: LedgerLine[] = result.budget.lines.map((l) => {
    const before = firstAmount(l.category);
    return { key: l.category, label: l.label, amount: l.amount, was: before !== l.amount ? before : undefined };
  });
  const returns = result.verdicts.filter((v) => v.itemId === "budget" && v.outcome === "sent_back").length;
  const rounds = (id: string) => result.verdicts.filter((v) => v.itemId === id).length;
  const f = fills(result, data.today);

  // Said before the scene, not under it: this may be another sample than the first screen's, with another currency.
  const facts = `${s.label}${input.city ? ` in ${input.city}` : ""}, ${input.guests} guests, ${wholeMoney(input.budget, cur)}`;
  const sample =
    data.back && data.back.sampleId !== data.day.sampleId
      ? `Here the sample changes to a ${facts.replace(/^./, (c) => c.toLowerCase())}. Its first budget was sent back, so you can see the check at work.`
      : `Sample: ${facts}.`;

  const brief = logs.find((l) => l.agent === "mastermind");
  const drafted = logs.find((l) => l.agent === "workhorse" && /budget lines/.test(l.text) && /^First draft/.test(l.text));
  const revised = logs.find((l) => l.agent === "workhorse" && /budget lines/.test(l.text) && /^Revised/.test(l.text));

  return (
    <section className="lp-how" id="how" aria-labelledby="lp-how-h">
      <div className="lp-how__text">
        <h2 className="lp-h2" id="lp-how-h">
          Three agents write your plan and check each other&apos;s numbers
        </h2>
        <p className="lp-how__sample">{sample}</p>
        <p className="lp-text">
          Mastermind splits the event into the budget, the day and the checklist. Workhorse drafts each part with tools that count exact sums, times and dates.
          Devil&apos;s Advocate checks every draft against rules and sends a weak part back with the numbers that prove the problem, until the part holds.
        </p>
      </div>

      <div className="lp-how__frame">
        <div className="scene lp-how__scene">
          <aside className="desk scene__desk" aria-label="The agents at work on the sample">
            <div className="scene__agents">
              <Agent agent="mastermind" />
              <Agent agent="workhorse" />
              <Agent agent="devil" />
            </div>
            <ol className="lp-calls">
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
          </aside>
          <Reveal className="stage lp-how__stage">
            <div className="scene__stage">
              <div className="scene__main">
                {returns > 0 ? (
                  <Page title="Budget" round={1} state="hold" owner="workhorse" headingLevel={3}>
                    <Ledger lines={firstLines} budget={input.budget} currency={cur} caption="Budget, first draft" />
                  </Page>
                ) : (
                  <Page title="Budget" state="go" owner="workhorse" headingLevel={3} fill={1}>
                    <Ledger lines={finalLines} budget={input.budget} currency={cur} caption="Budget" />
                  </Page>
                )}
              </div>
              <div className="scene__side lp-how__side">
                <Page title="The day" round={rounds("schedule")} state="go" owner="workhorse" headingLevel={3} fill={f.day}>
                  <div role="table" aria-label="The sample's day, first blocks">
                    {result.schedule.blocks.slice(0, SIDE_ROWS).map((b) => (
                      <PlanLine key={b.id} label={b.title} figure={b.start} />
                    ))}
                  </div>
                </Page>
                <Page title="Checklist" round={rounds("checklist")} state="go" owner="workhorse" headingLevel={3} fill={f.checklist}>
                  <div role="table" aria-label="The sample's first tasks">
                    {f.tasks.slice(0, SIDE_ROWS - 1).map((t) => (
                      <PlanLine key={t.id} label={t.title} figure={formatDay(t.due, false)} />
                    ))}
                  </div>
                </Page>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
