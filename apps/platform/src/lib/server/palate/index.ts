/**
 * Palate Explore — shared constants + helpers for /api/apps/palate/* routes.
 *
 * Mirrors the proven Coffee Share contract (see $lib/server/coffee) 1:1 for the
 * privacy/abuse model: app-issued anonymous key identity (no platform session),
 * per-IP rate limiting, author-only delete, payload cap, and distinct-IP
 * auto-hide. Palate-specific shape: recipe shares carry a sanitized recipe JSON
 * payload, tags, and servings, and track an `import_count` (cook/rating stay
 * LOCAL on-device — the server only knows how many times a recipe was imported).
 */
import { json } from '@sveltejs/kit';
import type { KVNamespace } from '@cloudflare/workers-types';
import { checkRateLimit, checkRateLimitDurable, clientKey } from '../wrapper/rate-limit';

export const PALATE_SHARE_KINDS = new Set(['recipe']);

export const PALATE_REPORT_REASONS = new Set(['inappropriate', 'spam', 'inaccurate', 'other']);

/**
 * Distinct reporter IPs needed before a share auto-hides pending moderation.
 * Keyed on connecting IP (not the rotatable anonKey), so one actor clearing
 * localStorage to mint fresh keys still counts as one reporter. Mirrors coffee.
 */
export const PALATE_REPORT_HIDE_THRESHOLD = 4;

/** Maximum JSON payload in bytes (not chars — TextEncoder for exact count). */
export const PAYLOAD_MAX_BYTES = 16 * 1024;

/** Maximum length of the serialised tags string. */
export const TAGS_MAX_LENGTH = 500;

/** Page size for /explore; fetches PAGE+1 to detect next page. */
export const EXPLORE_PAGE = 20;

/** Sort modes for /explore. `newest` orders by created_at; `imported` by import_count. */
export const PALATE_EXPLORE_SORTS = new Set(['newest', 'imported']);
export type PalateExploreSort = 'newest' | 'imported';

export const PALATE_SHARE_STATUSES = new Set(['visible', 'hidden', 'removed']);

export const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export function isValidKind(kind: unknown): kind is string {
  return typeof kind === 'string' && PALATE_SHARE_KINDS.has(kind);
}

export function isValidAnonKey(key: unknown): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(key);
}

export const PALATE_RATE_LIMITS: Record<string, number> = {
  share: 10, // upserts per minute — high-abuse vector
  report: 20,
  import: 60, // idempotent dedup write — bounded but generous for genuine browsing
  explore: 120, // public read — throttle to bound D1 read cost under scraping/flood
};

/**
 * Per-IP in-process rate limiter (token bucket). Returns a 429 Response when
 * exceeded, else null. A determined actor spread across isolates can bypass this;
 * the durable variant adds a KV backstop for hard limits. Mirrors coffee.
 */
export function palateRateLimited(
  request: Request,
  bucket: keyof typeof PALATE_RATE_LIMITS,
): Response | null {
  const ip = clientKey(request);
  // No identifiable client (internal SSR, tests) → other gates still apply.
  if (ip === 'local') return null;
  const rl = checkRateLimit({
    key: `palate:${bucket}:${ip}`,
    limit: PALATE_RATE_LIMITS[bucket] ?? 20,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}

export async function palateRateLimitedDurable(
  request: Request,
  bucket: keyof typeof PALATE_RATE_LIMITS,
  kv: KVNamespace,
): Promise<Response | null> {
  const ip = clientKey(request);
  if (ip === 'local') return null;
  const fast = palateRateLimited(request, bucket);
  if (fast !== null) return fast;
  const rl = await checkRateLimitDurable({
    kv,
    key: `palate:${bucket}:${ip}`,
    limit: PALATE_RATE_LIMITS[bucket] ?? 20,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}
