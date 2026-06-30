import type { KVNamespace } from '@cloudflare/workers-types';

/**
 * In-memory token-bucket rate limiter. Ported from
 * services/worker/src/rate-limit.ts. Per-isolate (per-region) — global
 * limits live in KV/DO; this is the cheap fallback the wrapper uses.
 *
 * NB: this token bucket is BEST-EFFORT and PER-ISOLATE. Cloudflare may run many
 * Worker isolates per region, so a determined actor spread across isolates can
 * exceed the nominal per-minute limit. A Durable-Object (or KV) limiter is the
 * hard-guarantee follow-up; this remains the cheap first line of defence.
 */

/**
 * Durable KV-backed windowed counter.
 *
 * Key scheme: `rl:<key>:<windowBucket>` where windowBucket = floor(now / windowMs).
 * Each key holds a numeric string incremented per request with TTL = windowMs (seconds).
 * On window rollover the key expires and a fresh counter starts at 1.
 *
 * RACE WINDOW: KV has no compare-and-swap. Two concurrent requests can both
 * read count=N, both write N+1, and together consume only one token instead of
 * two. In practice this is a small over-admission window (a few requests per
 * burst), far stronger than the per-isolate in-memory bucket which an actor
 * across isolates can bypass entirely. The in-memory bucket still runs first as
 * a cheap fast-reject, so the race only matters for requests that cleared the
 * local bucket.
 */

interface Bucket {
  tokens: number;
  lastRefill: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export interface CheckRateLimitInput {
  key: string;
  limit: number;
  windowMs: number;
}

export interface CheckRateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function checkRateLimit(input: CheckRateLimitInput): CheckRateLimitResult {
  const now = Date.now();
  let bucket = buckets.get(input.key);

  if (!bucket) {
    if (buckets.size >= MAX_BUCKETS) {
      const firstKey = buckets.keys().next().value;
      if (firstKey) buckets.delete(firstKey);
    }
    bucket = { tokens: input.limit, lastRefill: now };
    buckets.set(input.key, bucket);
  }

  const elapsed = now - bucket.lastRefill;
  const refill = (elapsed * input.limit) / input.windowMs;
  bucket.tokens = Math.min(input.limit, bucket.tokens + refill);
  bucket.lastRefill = now;

  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return { ok: true, remaining: Math.floor(bucket.tokens), retryAfterMs: 0 };
  }

  const deficit = 1 - bucket.tokens;
  const retryAfterMs = Math.ceil((deficit * input.windowMs) / input.limit);
  return { ok: false, remaining: 0, retryAfterMs };
}

export interface CheckRateLimitDurableInput {
  kv: KVNamespace;
  key: string;
  limit: number;
  windowMs: number;
  /** When true, check the budget WITHOUT consuming a token (a separate later call
   *  records the use). Lets a route only count successful, expensive operations. */
  peek?: boolean;
}

export async function checkRateLimitDurable(
  input: CheckRateLimitDurableInput,
): Promise<CheckRateLimitResult> {
  const { kv, key, limit, windowMs, peek } = input;
  const bucket = Math.floor(Date.now() / windowMs);
  const kvKey = `rl:${key}:${bucket}`;
  const ttlSeconds = Math.ceil(windowMs / 1000);

  // Read current count (may be null if this is the first request in the window).
  const raw = await kv.get(kvKey);
  const count = raw === null ? 0 : Number(raw);

  if (count >= limit) {
    // Compute how long until the window rolls over.
    const windowStartMs = bucket * windowMs;
    const retryAfterMs = windowStartMs + windowMs - Date.now();
    return { ok: false, remaining: 0, retryAfterMs: Math.max(1000, retryAfterMs) };
  }

  // Increment unless we're only peeking. KV lacks CAS — see race-window comment.
  if (!peek) {
    await kv.put(kvKey, String(count + 1), { expirationTtl: ttlSeconds });
  }
  return { ok: true, remaining: limit - count - 1, retryAfterMs: 0 };
}

/**
 * Derive a client identifier from the request. Uses cf-connecting-ip (set by
 * Cloudflare's edge, not client-spoofable) and finally a static "local" tag.
 *
 * The spoofable x-forwarded-for fallback was deliberately dropped: a client can
 * forge that header to rotate identities and defeat IP-keyed gates. We fail
 * closed to the 'local' sentinel instead — internal SSR + tests have no
 * cf-connecting-ip and intentionally bypass the IP gates, while real CF traffic
 * always carries cf-connecting-ip and is always identified.
 */
export function clientKey(req: Request): string {
  const cf = (req as Request & { cf?: { connectingIP?: string } }).cf;
  const ip =
    req.headers.get('cf-connecting-ip') ??
    cf?.connectingIP ??
    'local';
  return ip;
}
