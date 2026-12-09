/**
 * Content-Security-Policy for pages. Scripts run only with the per-request
 * nonce ('strict-dynamic' lets Next's own chunks load); no inline script
 * without it. Style attributes stay allowed because the budget bar sets widths
 * inline.
 */
export function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/** The JSON API returns no HTML, so it allows nothing at all. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'";
