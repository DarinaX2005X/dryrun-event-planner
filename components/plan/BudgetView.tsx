import type { BudgetDraft } from "@/lib/domain";
import { money } from "@/lib/context";
import { WhyNote } from "./WhyNote";

const SEGMENT_COLORS = [
  "#c8381f",
  "#1f6f63",
  "#d98e1e",
  "#3c5a8a",
  "#8a4b2a",
  "#5e7d3a",
  "#9b3f63",
  "#2f7f9a",
  "#7a6a2a",
  "#4d4d7a",
  "#a3542e",
  "#3f7a5c",
  "#6b4a8a",
  "#8a7a5c",
  "#56635c",
];

interface Props {
  budget: BudgetDraft;
  currency: string;
  guests: number;
  before?: BudgetDraft;
}

const perGuest = (amount: number, guests: number) => Math.round((amount / guests) * 100) / 100;

/** Stacked bar for the shape of the split, and the ledger table that carries the exact numbers. */
export function BudgetView({ budget, currency, guests, before }: Props) {
  const total = budget.lines.reduce((s, l) => s + l.amount, 0);
  const color = (i: number) => SEGMENT_COLORS[i % SEGMENT_COLORS.length];

  return (
    <section className="part" aria-labelledby="budget-title">
      <h3 id="budget-title">Budget split</h3>
      <div className="bar" aria-hidden="true">
        {budget.lines.map((l, i) => (
          <span key={l.category} style={{ width: `${(l.amount / total) * 100}%`, background: color(i) }} title={`${l.label}: ${money(l.amount, currency)}`} />
        ))}
      </div>
      <table className="ledger">
        <caption className="sr-only">Budget lines with amount, share of the total and amount per guest</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col" className="num">
              Amount
            </th>
            <th scope="col" className="num">
              Share
            </th>
            <th scope="col" className="num">
              Per guest
            </th>
          </tr>
        </thead>
        <tbody>
          {budget.lines.map((l, i) => {
            const old = before?.lines.find((x) => x.category === l.category)?.amount;
            const changed = before && old !== l.amount;
            return (
              <tr key={l.category}>
                <th scope="row">
                  <span className="swatch" style={{ background: color(i) }} aria-hidden="true" />
                  {l.label}
                  {l.note ? <span className="ledger-note">{l.note}</span> : null}
                  <WhyNote why={l.why} about={l.label} />
                </th>
                <td className="num">
                  {changed ? <del>{old === undefined ? "none" : money(old, currency)}</del> : null}
                  <span>{money(l.amount, currency)}</span>
                </td>
                <td className="num">{((l.amount / budget.total) * 100).toFixed(1)}%</td>
                <td className="num">{money(perGuest(l.amount, guests), currency)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td className="num">{money(total, currency)}</td>
            <td className="num">100%</td>
            <td className="num">{money(perGuest(total, guests), currency)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
