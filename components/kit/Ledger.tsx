import type { ReactNode } from "react";
import { PlanLine, type LineCheck } from "./Page";

export interface LedgerLine {
  key: string;
  label: string;
  detail?: string;
  amount: number;
  /** Amount before the last revision, if it changed. */
  was?: number;
  /** Devil's Advocate held this line: the check opens inside it. */
  check?: LineCheck;
}

export function money(amount: number, currency: string, locale = "en-US") {
  return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

/**
 * The budget sheet: the total as the subject in the display voice, the check that it adds up,
 * then label and amount on both edges, closed by the bookkeeping double rule.
 * Place inside a <Page>.
 */
export function Ledger({
  lines,
  budget,
  currency,
  caption = "Budget lines",
}: {
  lines: LedgerLine[];
  budget: number;
  currency: string;
  caption?: string;
  children?: ReactNode;
}) {
  const sum = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const diff = Math.round((budget - sum) * 100) / 100;
  return (
    <div className="ledger">
      <div className="ledger__sum">
        <span className={`ledger__total display${diff === 0 ? "" : " ledger__total--off"}`}>{money(sum, currency)}</span>
        <span className={`ledger__check${diff === 0 ? "" : " ledger__check--off"}`}>
          {diff === 0
            ? `Adds up to your ${money(budget, currency)} budget`
            : diff > 0
              ? `${money(diff, currency)} of your ${money(budget, currency)} not assigned`
              : `${money(-diff, currency)} over your ${money(budget, currency)} budget`}
        </span>
      </div>
      <div role="table" aria-label={caption}>
        {lines.map((l) => (
          <PlanLine
            key={l.key}
            label={l.label}
            detail={l.detail}
            figure={money(l.amount, currency)}
            was={l.was !== undefined ? money(l.was, currency) : undefined}
            check={l.check}
          />
        ))}
        <PlanLine label="Total" figure={money(sum, currency)} total />
      </div>
    </div>
  );
}
