import { Measure, money } from "@/components/kit";
import { Actions } from "./Hero";
import { Reveal } from "./Reveal";
import { wholeMoney, type Landing } from "./story";

/**
 * The ending answers the first screen. There the day was pulled out against the hour the venue closes and a red cut
 * marked where it does not hold; here the same plan's money comes out of the same case and stops inside its line.
 */
export function Finale({ data }: { data: Landing }) {
  const { day } = data;
  const { result, input } = day;
  const cur = input.currency;
  const total = Math.round(result.budget.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const m = result.dayRun.final.metrics;
  const adds = total === input.budget;
  const onTime = m.overtimeMinutes === 0 && m.actualFinish === m.plannedFinish;
  const say = [
    adds
      ? `Every line adds up to your ${wholeMoney(input.budget, cur)} budget`
      : `${wholeMoney(total, cur)} of your ${wholeMoney(input.budget, cur)} is assigned`,
    onTime ? `and the day ends at ${m.actualFinish}, when the venue closes.` : `and the day ends at ${m.actualFinish}.`,
  ].join(", ");
  // Numerals every few graduations, never on the blade's very end, where the hook hangs.
  const step = niceStep(input.budget / 24);
  const every = Math.round(total / step) % 4 === 0 ? 5 : 4;

  return (
    <section className="lp-finale" aria-labelledby="lp-finale-h">
      <h2 className="lp-finale__total display" id="lp-finale-h">
        <span className="sr-only">The sample&apos;s total: </span>
        {money(total, cur)}
      </h2>
      <p className="lp-finale__say">{say}</p>
      <Reveal className={`lp-finale__tape${adds ? " lp-finale__tape--exact" : ""}`}>
        <Measure
          size="hero"
          housing
          caption={`Sample: ${day.label}. The final budget laid against the budget`}
          verdict={adds ? "Exactly to the budget" : undefined}
          parts={result.budget.lines.map((l) => ({ key: l.category, label: l.label, value: l.amount }))}
          limit={input.budget}
          limitLabel={`Budget ${wholeMoney(input.budget, cur)}`}
          format={(n) => wholeMoney(Math.abs(n), cur)}
          step={step}
          majorEvery={every}
        />
      </Reveal>
      <Actions sampleId={day.sampleId} className="lp-actions lp-finale__go" />
    </section>
  );
}

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
