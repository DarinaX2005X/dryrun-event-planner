/**
 * The mark is a tape measure pulled out short of a limit line: the hook, the blade with its graduations
 * cut into the edge, and the mark it has to stay inside. It is what Dry Run does to a plan, in one shape.
 * One colour (currentColor), drawn as filled shapes so it holds at 16 px.
 */
export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      fill="currentColor"
    >
      <rect x="2.5" y="9" width="2.8" height="15" rx="0.8" />
      <path fillRule="evenodd" d="M5.3 12h17.2v9H5.3Z M9 12h1.6v3.4H9Z M13.2 12h1.8v4.8h-1.8Z M17.6 12h1.6v3.4h-1.6Z" />
      <rect x="25.8" y="4" width="3" height="24" rx="1" />
    </svg>
  );
}

/** Mark and wordmark together. The word is set in the tape's numerals face, Anybody 800 at width 66. */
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
