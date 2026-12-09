/**
 * Which engine planned this, said plainly where the plan is.
 * Live: a language model writes and criticises; Offline: the rule engine does everything, no key needed.
 * Sums, dates and the run of the day are computed by code in both modes.
 */
export function ModePlate({ mode, detail }: { mode: "live" | "offline"; detail?: string }) {
  return (
    <span className={`mode mode--${mode}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
        {mode === "live" ? (
          <>
            <circle cx="8" cy="8" r="6" />
            <circle cx="8" cy="8" r="2.5" fill="currentColor" stroke="none" />
          </>
        ) : (
          <>
            <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
            <path d="M5 6.5h6M5 9.5h4" strokeLinecap="round" />
          </>
        )}
      </svg>
      {mode === "live" ? "Live AI" : "Offline rules"}
      {detail && <span className="mode__detail">{detail}</span>}
    </span>
  );
}
