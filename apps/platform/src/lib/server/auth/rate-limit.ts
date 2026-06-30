import type { D1Database } from '@cloudflare/workers-types';

export type MagicLinkRateLimitResult =
  | { ok: true; remaining: number; retryAfterMs: 0 }
  | { ok: false; remaining: 0; retryAfterMs: number };

interface RateRow {
  count: number;
  reset_at: string;
}

export async function checkMagicLinkRateLimit(input: {
  db: D1Database;
  request: Request;
  email: string;
  now?: Date;
}): Promise<MagicLinkRateLimitResult> {
  const now = input.now ?? new Date();
  const email = input.email.trim().toLowerCase();
  const ip = clientIp(input.request);
  const checks = await Promise.all([
    increment(input.db, `auth:magic:ip:${await digest(ip)}`, 20, 15 * 60_000, now),
    increment(input.db, `auth:magic:email:${await digest(email)}`, 5, 15 * 60_000, now),
    increment(input.db, `auth:magic:pair:${await digest(`${ip}|${email}`)}`, 3, 5 * 60_000, now),
  ]);
  const blocked = checks.filter((check) => !check.ok);
  if (blocked.length > 0) {
    return { ok: false, remaining: 0, retryAfterMs: Math.max(...blocked.map((b) => b.retryAfterMs)) };
  }
  return { ok: true, remaining: Math.min(...checks.map((c) => c.remaining)), retryAfterMs: 0 };
}

/**
 * Per-IP durable throttle for the RFC 8628 device-grant endpoints
 * (`/api/auth/{cli,web}/{device,poll,approve}`). These were ported
 * "contract-preserved" without the rate limiting the magic-link flow got,
 * leaving device-code creation, user_code brute-force (approve), and poll
 * floods unthrottled. Backed by the same durable `auth_rate_limits` table so
 * the ceiling survives isolate recycling.
 *
 * - `create`: creating device codes (abuse: table flooding / phishing setup)
 * - `approve`: binding a user_code to the session (abuse: user_code guessing)
 * - `poll`: exchanging a device_code (high-frequency by design → generous,
 *   flood-only ceiling; the device_code itself is a 32-byte secret)
 */
export async function checkDeviceCodeRateLimit(input: {
  db: D1Database;
  request: Request;
  action: 'create' | 'approve' | 'poll';
  now?: Date;
}): Promise<MagicLinkRateLimitResult> {
  const now = input.now ?? new Date();
  const ipKey = await digest(clientIp(input.request));
  const limits: Record<typeof input.action, { limit: number; windowMs: number }> = {
    create: { limit: 30, windowMs: 15 * 60_000 },
    approve: { limit: 20, windowMs: 15 * 60_000 },
    poll: { limit: 240, windowMs: 5 * 60_000 },
  };
  const { limit, windowMs } = limits[input.action];
  return increment(input.db, `auth:device:${input.action}:ip:${ipKey}`, limit, windowMs, now);
}

/**
 * Generic durable rate limit backed by the same atomic `auth_rate_limits`
 * upsert. Use for abuse-sensitive write endpoints (deploy, rollback,
 * github-dispatch, app reports) that previously relied on the per-isolate
 * in-memory limiter and so were bypassable across Cloudflare isolates / cold
 * starts. Pass an already-namespaced `key` (e.g. `deploy:maker:<userId>`).
 */
export async function checkDurableRateLimit(input: {
  db: D1Database;
  key: string;
  limit: number;
  windowMs: number;
  now?: Date;
}): Promise<MagicLinkRateLimitResult> {
  return increment(input.db, input.key, input.limit, input.windowMs, input.now ?? new Date());
}

/** SHA-256 of the caller IP — safe to use as a durable rate-limit key segment. */
export async function hashClientIp(request: Request): Promise<string> {
  return digest(clientIp(request));
}

/** Shared 429 body for a blocked rate-limit result. */
export function rateLimitedResponse(result: { retryAfterMs: number }): Response {
  const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
  return new Response(
    JSON.stringify({ error: 'rate_limited', retry_after_ms: result.retryAfterMs }),
    {
      status: 429,
      headers: {
        'content-type': 'application/json',
        'retry-after': String(retryAfterSeconds),
      },
    },
  );
}

async function increment(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
  now: Date,
): Promise<MagicLinkRateLimitResult> {
  const nowIso = now.toISOString();
  const resetIso = new Date(now.getTime() + windowMs).toISOString();
  const row = await db
    .prepare(
      `INSERT INTO auth_rate_limits ("key", "count", "reset_at", "updated_at")
       VALUES (?, 1, ?, ?)
       ON CONFLICT("key") DO UPDATE SET
         "count" = CASE
           WHEN auth_rate_limits."reset_at" <= ? THEN 1
           ELSE auth_rate_limits."count" + 1
         END,
         "reset_at" = CASE
           WHEN auth_rate_limits."reset_at" <= ? THEN excluded."reset_at"
           ELSE auth_rate_limits."reset_at"
         END,
         "updated_at" = excluded."updated_at"
       RETURNING "count", "reset_at"`,
    )
    .bind(key, resetIso, nowIso, nowIso, nowIso)
    .first<RateRow>();
  const count = Number(row?.count ?? limit + 1);
  if (count > limit) {
    return { ok: false, remaining: 0, retryAfterMs: Math.max(1000, Date.parse(row?.reset_at ?? resetIso) - now.getTime()) };
  }
  return { ok: true, remaining: Math.max(0, limit - count), retryAfterMs: 0 };
}

/**
 * Derives the client IP from Cloudflare-injected sources only.
 *
 * x-forwarded-for is intentionally excluded: a client can forge it to rotate
 * identities and bypass IP-keyed rate gates. We rely on cf-connecting-ip
 * (set by CF's edge, not spoofable by clients) and then the cf.connectingIP
 * property. When neither is present (local dev / tests) we fall back to the
 * 'local' sentinel so internal traffic is bucketed together.
 */
function clientIp(request: Request): string {
  const cf = (request as Request & { cf?: { connectingIP?: string } }).cf;
  return request.headers.get('cf-connecting-ip') ?? cf?.connectingIP ?? 'local';
}

async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
