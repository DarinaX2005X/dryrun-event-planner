/**
 * In-memory guards for the planning endpoint. They live per server instance,
 * which is enough to stop casual abuse and repeated identical calls on a
 * small deployment; a shared store would replace them at scale.
 */

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Returns how many seconds to wait, or 0 when the call is allowed. */
  check(key: string, now: number = Date.now()): number {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return Math.ceil((this.windowMs - (now - recent[0])) / 1000);
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.prune(now);
    return 0;
  }

  private prune(now: number) {
    for (const [k, v] of this.hits) if (v.every((t) => now - t >= this.windowMs)) this.hits.delete(k);
  }
}

export class LruCache<V> {
  private map = new Map<string, { value: V; expires: number }>();
  constructor(
    private readonly max: number,
    private readonly ttlMs: number,
  ) {}

  get(key: string, now: number = Date.now()): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires < now) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: V, now: number = Date.now()) {
    this.map.delete(key);
    this.map.set(key, { value, expires: now + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Client identity for the per-client rate limit.
 * - On Vercel (VERCEL is set) the edge writes x-vercel-forwarded-for.
 * - Behind another proxy such as Cloud Run, set TRUSTED_PROXY=1: the rightmost
 *   X-Forwarded-For entry (the one the proxy appends) is used. x-real-ip is
 *   accepted only when TRUSTED_PROXY_HEADER=x-real-ip.
 * - Otherwise the key is best effort (rightmost X-Forwarded-For or
 *   "anonymous"); a separate global cap in the handler still bounds the total,
 *   so neither spoofing nor one noisy caller can take the service down.
 * The leftmost X-Forwarded-For entry is client-controlled and never used.
 */
let warned = false;
export function clientKey(headers: Headers, env: Record<string, string | undefined> = process.env): string {
  const rightmost = () => {
    const chain =
      headers
        .get("x-forwarded-for")
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean) ?? [];
    return chain[chain.length - 1];
  };
  if (env.VERCEL) {
    const vercel = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercel) return vercel;
  }
  if (env.TRUSTED_PROXY === "1") {
    if (env.TRUSTED_PROXY_HEADER === "x-real-ip") {
      const real = headers.get("x-real-ip")?.trim();
      if (real) return real;
    }
    return rightmost() ?? "anonymous";
  }
  if (!env.VERCEL && env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn("[dryrun] Neither VERCEL nor TRUSTED_PROXY is set: per-client rate limiting is best effort. The global cap still applies.");
  }
  return rightmost() ?? "anonymous";
}

/** Reads a request body as text, refusing to buffer more than `max` bytes. */
export async function readBodyLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
