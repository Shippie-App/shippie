/**
 * POST /api/cannon/reports {takeId, anonKey, reason} -> { ok, hidden }
 *
 * The Terrace report path. One report per anonymous key per take
 * (INSERT OR IGNORE); when distinct reporters reach REPORT_HIDE_THRESHOLD the
 * take auto-hides pending review — it stops being served, voteable, or
 * repliable, but is never deleted (an admin can restore or remove it).
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  REPORT_HIDE_THRESHOLD,
  REPORT_REASONS,
  cors,
  isValidAnonKey,
  cannonRateLimited,
  cannonRateLimitedDurable,
} from '$lib/server/cannon';
import { clientKey } from '$lib/server/wrapper/rate-limit';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await cannonRateLimitedDurable(request, 'report', kv)
    : cannonRateLimited(request, 'report');
  if (limited) return limited;

  let body: { takeId?: unknown; anonKey?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { takeId, anonKey, reason } = body;
  if (typeof takeId !== 'string' || takeId.length === 0 || takeId.length > 64) {
    return json({ error: 'invalid-take' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (typeof reason !== 'string' || !REPORT_REASONS.has(reason)) {
    return json({ error: 'invalid-reason' }, { status: 400, headers: cors });
  }

  const take = await db
    .prepare('SELECT id, status FROM cannon_takes WHERE id = ?1')
    .bind(takeId)
    .first<{ id: string; status: string }>();
  if (!take || take.status === 'removed') {
    return json({ error: 'not-found' }, { status: 404, headers: cors });
  }

  // The (take_id, anon_key) PRIMARY KEY still enforces one report per key. We
  // also stamp the connecting IP so the hide decision can count DISTINCT IPs —
  // rotated anonKeys from one IP can no longer auto-hide a take.
  const reporterIp = clientKey(request);
  await db
    .prepare(
      'INSERT OR IGNORE INTO cannon_reports (take_id, anon_key, reason, created_at, reporter_ip) VALUES (?1, ?2, ?3, ?4, ?5)',
    )
    .bind(takeId, anonKey, reason, Date.now(), reporterIp)
    .run();

  // Auto-hide on DISTINCT reporter IPs (not anonKeys). report_count tracks the
  // raw report rows; the hide gate uses the distinct-IP tally.
  const ipCount = await db
    .prepare('SELECT COUNT(DISTINCT reporter_ip) AS n FROM cannon_reports WHERE take_id = ?1')
    .bind(takeId)
    .first<{ n: number }>();
  const distinctIps = ipCount?.n ?? 0;

  const shouldHide = distinctIps >= REPORT_HIDE_THRESHOLD && take.status === 'visible';
  // Derive report_count from a subquery in the UPDATE itself, so it's always the
  // true row count at write time — a read-then-write of COUNT(*) loses updates
  // under concurrent reports and can leave the counter below the real total.
  await db
    .prepare(
      shouldHide
        ? "UPDATE cannon_takes SET report_count = (SELECT COUNT(*) FROM cannon_reports WHERE take_id = ?1), status = 'hidden' WHERE id = ?1"
        : 'UPDATE cannon_takes SET report_count = (SELECT COUNT(*) FROM cannon_reports WHERE take_id = ?1) WHERE id = ?1',
    )
    .bind(takeId)
    .run();

  return json({ ok: true, hidden: shouldHide || take.status === 'hidden' }, { headers: cors });
};
