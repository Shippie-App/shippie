/**
 * POST /api/apps/palate/share/import
 *   {shareId, anonKey} → { ok, imported, importCount }
 *
 * Idempotent import tally. When an anon key imports a shared recipe into its own
 * (local) cookbook, we record one row per (share_id, anon_key) in the imports
 * dedup table (INSERT OR IGNORE) and bump `import_count` ONLY on a fresh insert.
 * Re-importing the same recipe from the same key is a no-op for the counter, so
 * the tally reflects distinct importers, not raw clicks.
 *
 * 404s on a missing or removed share (mirrors the report route): you can't
 * import a recipe that was taken down. A hidden share can still be re-imported
 * by someone who already has the link (it just won't surface in /explore).
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  cors,
  isValidAnonKey,
  palateRateLimited,
  palateRateLimitedDurable,
} from '$lib/server/palate';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await palateRateLimitedDurable(request, 'import', kv)
    : palateRateLimited(request, 'import');
  if (limited) return limited;

  let body: { shareId?: unknown; anonKey?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { shareId, anonKey } = body;
  if (typeof shareId !== 'string' || shareId.length === 0 || shareId.length > 64) {
    return json({ error: 'invalid-share-id' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }

  const share = await db
    .prepare('SELECT id, status FROM palate_recipe_shares WHERE id = ?1')
    .bind(shareId)
    .first<{ id: string; status: string }>();
  if (!share || share.status === 'removed') {
    return json({ error: 'not-found' }, { status: 404, headers: cors });
  }

  // Idempotent dedup: one row per (share_id, anon_key). meta.changes is 1 on a
  // fresh insert, 0 when this key already imported the recipe.
  const insert = await db
    .prepare(
      'INSERT OR IGNORE INTO palate_recipe_share_imports (share_id, anon_key, created_at) VALUES (?1, ?2, ?3)',
    )
    .bind(shareId, anonKey, Date.now())
    .run();
  const fresh = ((insert as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0;

  // Only bump the public tally on a genuinely new importer.
  if (fresh) {
    await db
      .prepare('UPDATE palate_recipe_shares SET import_count = import_count + 1 WHERE id = ?1')
      .bind(shareId)
      .run();
  }

  const row = await db
    .prepare('SELECT import_count FROM palate_recipe_shares WHERE id = ?1')
    .bind(shareId)
    .first<{ import_count: number }>();

  return json(
    { ok: true, imported: fresh, importCount: row?.import_count ?? 0 },
    { headers: cors },
  );
};
