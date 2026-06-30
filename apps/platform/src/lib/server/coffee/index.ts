/**
 * Coffee Explore — shared constants + helpers for /api/apps/coffee/* routes.
 *
 * Identity is the app-issued anonymous key (same idiom as cannon/golazo): the
 * showcase generates a UUID client-side and sends it with every write. The
 * server never sees a platform session.
 */
import { json } from '@sveltejs/kit';
import type { KVNamespace } from '@cloudflare/workers-types';
import { checkRateLimit, checkRateLimitDurable, clientKey } from '../wrapper/rate-limit';

export const COFFEE_SHARE_KINDS = new Set(['bag', 'recipe', 'score']);

export const COFFEE_REPORT_REASONS = new Set(['inappropriate', 'spam', 'inaccurate', 'other']);

/**
 * Distinct reporter IPs needed before a share auto-hides pending moderation.
 * Keyed on connecting IP (not the rotatable anonKey), so one actor clearing
 * localStorage to mint fresh keys still counts as one reporter.
 */
export const COFFEE_REPORT_HIDE_THRESHOLD = 4;

/** Maximum JSON payload in bytes (not chars — TextEncoder for exact count). */
export const PAYLOAD_MAX_BYTES = 8 * 1024;

/** Page size for /explore; fetches PAGE+1 to detect next page. */
export const EXPLORE_PAGE = 20;

export const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export function isValidKind(kind: unknown): kind is string {
  return typeof kind === 'string' && COFFEE_SHARE_KINDS.has(kind);
}

export function isValidAnonKey(key: unknown): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(key);
}

export const COFFEE_RATE_LIMITS: Record<string, number> = {
  share: 10, // upserts per minute — high-abuse vector
  report: 20,
  explore: 120, // public read — throttle to bound D1 read cost under scraping/flood
};

/**
 * Per-IP in-process rate limiter (token bucket). Returns a 429 Response when
 * exceeded, else null. A determined actor spread across isolates can bypass this;
 * the durable variant adds a KV backstop for hard limits.
 */
export function coffeeRateLimited(
  request: Request,
  bucket: keyof typeof COFFEE_RATE_LIMITS,
): Response | null {
  const ip = clientKey(request);
  // No identifiable client (internal SSR, tests) → other gates still apply.
  if (ip === 'local') return null;
  const rl = checkRateLimit({
    key: `coffee:${bucket}:${ip}`,
    limit: COFFEE_RATE_LIMITS[bucket] ?? 20,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}

export async function coffeeRateLimitedDurable(
  request: Request,
  bucket: keyof typeof COFFEE_RATE_LIMITS,
  kv: KVNamespace,
): Promise<Response | null> {
  const ip = clientKey(request);
  if (ip === 'local') return null;
  const fast = coffeeRateLimited(request, bucket);
  if (fast !== null) return fast;
  const rl = await checkRateLimitDurable({
    kv,
    key: `coffee:${bucket}:${ip}`,
    limit: COFFEE_RATE_LIMITS[bucket] ?? 20,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}
