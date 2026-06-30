/**
 * POST /api/apps/palate/share/report
 *   {shareId, anonKey, reason} → { ok, hidden }
 *
 * Community report path. One report per (share_id, anon_key) pair (INSERT OR
 * IGNORE). When distinct reporter IPs reach PALATE_REPORT_HIDE_THRESHOLD the
 * share auto-hides pending admin review — it stops appearing in /explore but
 * is never deleted. An admin can restore or remove it via /admin/moderation.
 *
 * The hide gate counts DISTINCT reporter IPs (not anonKeys) so an actor
 * clearing localStorage to mint fresh keys cannot auto-hide a share from a
 * single IP. Mirrors the coffee share report route exactly.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  PALATE_REPORT_HIDE_THRESHOLD,
  PALATE_REPORT_REASONS,
  cors,
  isValidAnonKey,
  palateRateLimited,
  palateRateLimitedDurable,
} from '$lib/server/palate';
import { clientKey } from '$lib/server/wrapper/rate-limit';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await palateRateLimitedDurable(request, 'report', kv)
    : palateRateLimited(request, 'report');
  if (limited) return limited;

  let body: { shareId?: unknown; anonKey?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { shareId, anonKey, reason } = body;

  if (typeof shareId !== 'string' || shareId.length === 0 || shareId.length > 64) {
    return json({ error: 'invalid-share-id' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (typeof reason !== 'string' || !PALATE_REPORT_REASONS.has(reason)) {
    return json({ error: 'invalid-reason' }, { status: 400, headers: cors });
  }

  const share = await db
    .prepare('SELECT id, status FROM palate_recipe_shares WHERE id = ?1')
    .bind(shareId)
    .first<{ id: string; status: string }>();
  if (!share || share.status === 'removed') {
    return json({ error: 'not-found' }, { status: 404, headers: cors });
  }

  // The (share_id, anon_key) PRIMARY KEY enforces one report per key.
  // Reporter IP is stored so the hide gate can count DISTINCT IPs — rotated
  // anonKeys from one IP can never auto-hide a share.
  const reporterIp = clientKey(request);
  await db
    .prepare(
      'INSERT OR IGNORE INTO palate_recipe_share_reports (share_id, anon_key, reason, created_at, reporter_ip) VALUES (?1, ?2, ?3, ?4, ?5)',
    )
    .bind(shareId, anonKey, reason, Date.now(), reporterIp)
    .run();

  // Auto-hide gate: count DISTINCT reporter IPs (not raw report rows).
  const ipCount = await db
    .prepare(
      'SELECT COUNT(DISTINCT reporter_ip) AS n FROM palate_recipe_share_reports WHERE share_id = ?1',
    )
    .bind(shareId)
    .first<{ n: number }>();
  const distinctIps = ipCount?.n ?? 0;

  const shouldHide = distinctIps >= PALATE_REPORT_HIDE_THRESHOLD && share.status === 'visible';

  // Derive report_count from a subquery at write-time so it's always accurate
  // under concurrent reports (no read-then-write race on the counter).
  await db
    .prepare(
      shouldHide
        ? "UPDATE palate_recipe_shares SET report_count = (SELECT COUNT(*) FROM palate_recipe_share_reports WHERE share_id = ?1), status = 'hidden' WHERE id = ?1"
        : 'UPDATE palate_recipe_shares SET report_count = (SELECT COUNT(*) FROM palate_recipe_share_reports WHERE share_id = ?1) WHERE id = ?1',
    )
    .bind(shareId)
    .run();

  return json({ ok: true, hidden: shouldHide || share.status === 'hidden' }, { headers: cors });
};
