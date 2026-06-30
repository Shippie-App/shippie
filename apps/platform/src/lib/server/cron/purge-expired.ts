import type { CronEnv } from './index';
import { purgeDropObjects } from '$server/drops/r2-purge';
import { purgeExpiredCollections, closeCollectionUnchecked } from '$server/collections/service';
import { purgeExpiredTransfers } from '$server/vault/transfer';
import type { VaultD1 } from '$server/vault/identity';

/**
 * Hourly: physically free storage for Drops past their TTL. Drops expire
 * LOGICALLY today (serve → 410, KV self-expires) but their R2 objects + D1
 * rows are never reclaimed. This deletes them, then sweeps expired collections
 * (D1-only — collections hold no R2 objects). Idempotent; bounded per run.
 */
export async function purgeExpired(
  env: CronEnv,
): Promise<{ dropsPurged: number; objectsDeleted: number; collectionsPurged: number }> {
  const nowIso = new Date().toISOString();
  let dropsPurged = 0;
  let objectsDeleted = 0;

  // Drops past TTL and not already purged. Bound the batch so a backlog can't
  // exhaust a cron invocation; the next tick continues.
  const expired = await env.DB.prepare(
    `SELECT id, collection_id FROM drops
       WHERE expires_at <= ? AND state != 'deleted'
       ORDER BY expires_at ASC
       LIMIT 200`,
  )
    .bind(nowIso)
    .all<{ id: string; collection_id: string | null }>();

  for (const { id, collection_id } of expired.results ?? []) {
    if (env.APPS) {
      objectsDeleted += await purgeDropObjects({ r2: env.APPS, db: env.DB, dropId: id }).catch(() => 0);
    }
    // Close the bound collection so it can't be written to after the drop is gone
    // (its TTL is normally synced, but belt-and-braces against any drift).
    if (collection_id) {
      await closeCollectionUnchecked({ db: env.DB, kv: env.CACHE, id: collection_id }).catch(() => {});
    }
    // drop_versions + drop_reports cascade/cleanup, then the drop row.
    await env.DB.prepare(`DELETE FROM drop_versions WHERE drop_id = ?`).bind(id).run();
    await env.DB.prepare(`DELETE FROM drop_reports WHERE drop_id = ?`).bind(id).run();
    // Tombstone: keep id/state/timestamps for the live-footprint count, but NULL
    // the creator PII (IP hash, collector key, title) — a deleted Drop shouldn't
    // retain identifying data on a server-blind product.
    await env.DB.prepare(
      `UPDATE drops SET state = 'deleted', deleted_at = ?, updated_at = ?,
         ip_hash = NULL, collector_public_key_b64 = NULL, title = NULL
       WHERE id = ?`,
    )
      .bind(nowIso, nowIso, id)
      .run();
    dropsPurged++;
  }

  const collectionsPurged = await purgeExpiredCollections({ db: env.DB })
    .then((r) => r?.purged ?? 0)
    .catch(() => 0);

  // Reclaim consumed/abandoned one-time device-transfer rows past their TTL.
  // (Consume already filters expired rows out, so this is housekeeping.)
  await purgeExpiredTransfers(env.DB as unknown as VaultD1).catch(() => {});

  console.log(
    `[cron:purge-expired] drops=${dropsPurged} objects=${objectsDeleted} collections=${collectionsPurged}`,
  );
  return { dropsPurged, objectsDeleted, collectionsPurged };
}
