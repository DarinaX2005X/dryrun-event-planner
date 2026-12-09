import { Ledger, Page, PlanLine } from "@/components/kit";
import { fills, formatDay, fromToday, type Landing } from "./story";

const TASKS_SHOWN = 6;

/**
 * What a person leaves with: the same sample's three parts as boards on the mat, approved,
 * each tape as long as the part really uses of its limit.
 */
export function Result({ data }: { data: Landing }) {
  const { day, today } = data;
  const { result, input } = day;
  const rounds = (id: string) => result.verdicts.filter((v) => v.itemId === id).length;
  const blocks = result.schedule.blocks;
  const f = fills(result, today);

  return (
    <section className="lp-result" aria-labelledby="lp-result-h">
      <div className="lp-result__head">
        <h2 className="lp-h2" id="lp-result-h">
          You leave with a plan you can start on this week
        </h2>
        <p className="lp-text">
          The budget adds up to the cent. The day has its times and enough staff to keep them. Every task has a date counted from today, with the urgent ones
          marked. Add the day and the deadlines to your calendar, print the plan or send it as a link to whoever is helping you.
        </p>
      </div>

      <div className="lp-result__boards">
        <div className="lp-result__main">
          <Page title="Budget" round={rounds("budget")} state="go" owner="workhorse" headingLevel={3} fill={f.budget}>
            <Ledger
              lines={result.budget.lines.map((l) => ({ key: l.category, label: l.label, amount: l.amount }))}
              budget={input.budget}
              currency={input.currency}
              caption="Final budget"
              measure={false}
            />
          </Page>
        </div>
        <div className="lp-result__side">
          <Page title="The day" round={rounds("schedule")} state="go" owner="workhorse" headingLevel={3} fill={f.day} className="lp-result__day">
            <div role="table" aria-label="Schedule of the day">
              {blocks.map((b) => (
                <PlanLine key={b.id} label={b.title} detail={`until ${b.end}`} figure={b.start} />
              ))}
            </div>
          </Page>
          <Page title="Checklist" round={rounds("checklist")} state="go" owner="workhorse" headingLevel={3} fill={f.checklist}>
            <p className="lp-note">Dates counted from today, {formatDay(today, false)}</p>
            <div role="table" aria-label="First tasks on the checklist">
              {f.tasks.slice(0, TASKS_SHOWN).map((t) => (
                <PlanLine key={t.id} label={t.title} detail={`${t.rush ? "Rush, " : ""}${fromToday(today, t.due)}`} figure={formatDay(t.due, false)} />
              ))}
            </div>
          </Page>
        </div>
      </div>
    </section>
  );
}
