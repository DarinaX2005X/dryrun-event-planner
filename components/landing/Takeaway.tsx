import { Ledger, Page, PlanLine } from "@/components/kit";
import { Actions } from "./Hero";
import { formatDay, fromToday, type Rehearsal } from "./story";

const TASKS_SHOWN = 6;

/** The ending answers the opening: the same plan, approved, filed as a stack you take home. */
export function Takeaway({ r }: { r: Rehearsal }) {
  const { result, today, currency, budget } = r;
  const rounds = (id: string) => result.verdicts.filter((v) => v.itemId === id).length;
  const dayFixed = r.fixerChanges.length > 0;
  const tasks = [...result.checklist.tasks].sort((a, b) => a.due.localeCompare(b.due)).slice(0, TASKS_SHOWN);
  const blocks = result.schedule.blocks;

  return (
    <section className="lp-take" aria-labelledby="lp-take-h">
      <div className="lp-take__head">
        <h2 className="lp-h2" id="lp-take-h">
          You leave with a plan you can start on this week
        </h2>
        <p className="lp-text">
          The budget adds up to the cent. The day has its times and enough staff to keep them. Every task has a date counted from today, with the urgent ones
          marked. Add the day and the deadlines to your calendar, print the plan or send it to whoever is helping you as a link.
        </p>
      </div>

      <div className="lp-take__stack">
        <div className="lp-filed lp-filed--1">
          <Page title="Budget" round={rounds("budget")} state="go" owner="workhorse" headingLevel={3}>
            <Ledger
              lines={result.budget.lines.map((l) => ({ key: l.category, label: l.label, amount: l.amount }))}
              budget={budget}
              currency={currency}
              caption="Final budget"
            />
          </Page>
        </div>
        <div className="lp-filed lp-filed--2">
          <Page title="The day" round={rounds("schedule") + (dayFixed ? 1 : 0)} state="go" owner="workhorse" headingLevel={3}>
            <div role="table" aria-label="Schedule of the day">
              {blocks.map((b) => (
                <PlanLine key={b.id} label={b.title} detail={`until ${b.end}`} figure={b.start} />
              ))}
            </div>
          </Page>
        </div>
        <div className="lp-filed lp-filed--3">
          <Page title="Checklist" round={rounds("checklist")} state="go" owner="workhorse" headingLevel={3}>
            <p className="lp-today">Dates counted from today, {formatDay(today, false)}</p>
            <div role="table" aria-label="First tasks on the checklist">
              {tasks.map((t) => (
                <PlanLine key={t.id} label={t.title} detail={`${t.rush ? "Rush, " : ""}${fromToday(today, t.due)}`} figure={formatDay(t.due, false)} />
              ))}
            </div>
          </Page>
        </div>
      </div>

      <Actions r={r} className="lp-take__go" />
    </section>
  );
}
