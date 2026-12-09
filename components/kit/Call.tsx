/**
 * A call is the state of anything in Dry Run, said the way a stage manager says it:
 * a small cue lamp plus its word. Never colour alone, never a pill.
 */
export type CallKind = "queued" | "drafting" | "standby" | "hold" | "go" | "yours";

/** Mirrors ItemState in lib/domain.ts without importing it, so the kit has no logic dependency. */
export type ItemStateLike = "queued" | "in_progress" | "in_review" | "sent_back" | "approved" | "escalated" | "unchanged";

export const CALL_WORD: Record<CallKind, string> = {
  queued: "Waiting",
  drafting: "Drafting",
  standby: "Checking",
  hold: "Sent back",
  go: "Approved",
  yours: "Your decision",
};

export function callFor(state: ItemStateLike): CallKind {
  switch (state) {
    case "in_progress":
      return "drafting";
    case "in_review":
      return "standby";
    case "sent_back":
      return "hold";
    case "approved":
    case "unchanged":
      return "go";
    case "escalated":
      return "yours";
    default:
      return "queued";
  }
}

export function Call({ kind, word, className }: { kind: CallKind; word?: string; className?: string }) {
  return (
    <span className={["call", `call--${kind}`, className].filter(Boolean).join(" ")}>
      <span className="call__lamp" aria-hidden="true" />
      {word ?? CALL_WORD[kind]}
    </span>
  );
}
