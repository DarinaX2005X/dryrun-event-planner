import { money } from "@/lib/context";
import { Measure } from "./Measure";
import { PlanLine, type LineCheck } from "./Page";
import type { WhyLike } from "./Reason";

export interface LedgerLine {
  key: string;
  label: string;
  detail?: string;
  amount: number;
  /** Amount before the last revision, if it changed. */
  was?: number;
  /** Devil's Advocate held this line: the check opens inside it. */
  check?: LineCheck;
  /** "Why?" under the line: which agent set this amount and why. */
  why?: WhyLike;
}

/** The one money format of the product, shared with the engine: "₹60,000", "$13.95". */
export { money };

/** Numerals printed on the budget tape: whole, and short for big sums ("₹1.2M"), never prose. */
function scaleMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0, notation: amount >= 100000 ? "compact" : "standard" }).format(
    amount,
  );
}

/**
 * The budget: the total as the subject in the tape's numerals, the lines laid along a tape against
 * the budget (what runs past it is red), then label and amount on both edges, closed by the double rule.
 * `measure={false}` drops the tape where another Measure already shows it.
 *
 * On a board in hold (a line with `check`, or `held`), the disputed line is the subject: the total steps
 * down to a quiet line under the table and stops saying "Adds up", because the sum is not settled yet.
 */
export function Ledger({
  lines,
  budget,
  currency,
  caption = "Budget lines",
  measure = true,
  held,
}: {
  lines: LedgerLine[];
  budget: number;
  currency: string;
  caption?: string;
  measure?: boolean;
  /**
   * The board is not settled. `true`: sent back for a fix (implied when any line carries a `check`).
   * `"yours"`: the budget waits on the person's decision, so nothing is "sent back" and the words say whose turn it is.
   */
  held?: boolean | "yours";
}) {
  const sum = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const diff = Math.round((budget - sum) * 100) / 100;
  const checked = lines.filter((l) => l.check).length;
  const hold = held ?? checked > 0;
  const yours = hold === "yours";
  const until = yours
    ? "until you decide"
    : checked
      ? `until the line${checked > 1 ? "s" : ""} sent back ${checked > 1 ? "are" : "is"} settled`
      : "until the budget sent back is redone";
  return (
    <div className={`ledger${hold ? " ledger--hold" : ""}`}>
      <div className="ledger__sum">
        <span className={`ledger__total display${diff === 0 ? "" : " ledger__total--off"}`}>{money(sum, currency)}</span>
        <span className={`ledger__check${diff === 0 ? "" : " ledger__check--off"}`}>
          {diff === 0 && hold
            ? `Totals ${money(budget, currency)}, ${until}`
            : diff === 0
              ? `Adds up to your ${money(budget, currency)} budget`
              : diff > 0
                ? `${money(diff, currency)} of your ${money(budget, currency)} not assigned`
                : `${money(-diff, currency)} over your ${money(budget, currency)} budget`}
        </span>
      </div>
      {measure && (
        <Measure
          bare
          caption="Laid against the budget"
          verdict={
            yours
              ? "Your decision"
              : hold
                ? checked
                  ? `${checked} line${checked > 1 ? "s" : ""} sent back`
                  : "Sent back for a fix"
                : diff === 0
                  ? "Exactly to the budget"
                  : undefined
          }
          parts={lines.map((l) => ({ key: l.key, label: l.label, value: l.amount, hold: !!l.check }))}
          limit={budget}
          limitLabel={`Budget ${scaleMoney(budget, currency)}`}
          format={(n) => scaleMoney(Math.abs(n), currency)}
        />
      )}
      <div role="table" aria-label={caption}>
        {lines.map((l) => (
          <PlanLine
            key={l.key}
            label={l.label}
            detail={l.detail}
            figure={money(l.amount, currency)}
            was={l.was !== undefined ? money(l.was, currency) : undefined}
            check={l.check}
            why={l.why}
          />
        ))}
        <PlanLine label="Total" figure={money(sum, currency)} total />
      </div>
    </div>
  );
}
