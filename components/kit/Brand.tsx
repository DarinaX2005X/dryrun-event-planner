/**
 * The mark is a ghost light: the single lamp on a stand that theatres leave on an empty stage.
 * It stands for the stage before the show, the moment Dry Run lives in.
 * One colour (currentColor), reads at 16 px as a lamp in a cage on a stand.
 */
export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="16" cy="9.5" r="7" />
      <circle cx="16" cy="9.5" r="3" fill="currentColor" stroke="none" />
      <path d="M16 16.5v9.5M16 26l-6 4M16 26l6 4" />
    </svg>
  );
}

/** Mark and wordmark together. Wordmark is set in the display voice at width 66. */
export function Brand({ href = "/" }: { href?: string }) {
  return (
    <a className="brand" href={href} aria-label="Dry Run, home">
      <Mark />
      <span className="brand__word" aria-hidden="true">
        Dry Run
      </span>
    </a>
  );
}
