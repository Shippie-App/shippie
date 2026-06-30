/**
 * prune-storage cron — runs daily (4am tick).
 *
 * Reclaims R2 that no other path frees:
 *  1. Old deploy versions. Every redeploy writes a fresh `apps/{slug}/v{n}/`
 *     prefix; the old ones live forever. We keep the newest KEEP_VERSIONS per app
 *     PLUS the active deploy's version (so recent rollbacks still have their
 *     files) and delete the rest. Driven entirely by D1 (reliable) — never by R2
 *     listing — and the active deploy is explicitly excluded so a live app can
 *     never lose its serving prefix.
 *  2. Renamed-app leftovers. A slug rename COPIES R2 to the new prefix and leaves
 *     the old one. Once the alias redirect has expired the old slug is
 *     unreachable, so its prefix + redirect row/KV are reclaimed.
 *
 * Destructive but conservative: bounded per run, best-effort deletes, idempotent
 * (a second run finds nothing). The trailing `/` on each prefix makes the delete
 * exact per version (`v1/` never matches `v10/`).
 */
import type { CronEnv } from './index';
import { purgePrefix } from '$server/account/erase';

/** Newest versions kept per app, on top of the active deploy's version. */
const KEEP_VERSIONS = 5;
const MAX_VERSION_PRUNES = 200;
const MAX_ALIAS_PRUNES = 200;

export interface PruneStorageResult {
  versionsPruned: number;
  aliasesPruned: number;
  objectsDeleted: number;
}

export async function pruneStorage(env: CronEnv): Promise<PruneStorageResult> {
  const result: PruneStorageResult = { versionsPruned: 0, aliasesPruned: 0, objectsDeleted: 0 };
  if (!env.APPS) return result;
  const r2 = env.APPS;

  // ── 1. Deploy-version pruning ───────────────────────────────────────────────
  try {
    const prunable = await env.DB.prepare(
      `WITH ranked AS (
         SELECT a.slug AS slug,
                d.version AS version,
                d.id AS deploy_id,
                a.active_deploy_id AS active_deploy_id,
                ROW_NUMBER() OVER (PARTITION BY d.app_id ORDER BY d.version DESC) AS rn
         FROM deploys d
         JOIN apps a ON a.id = d.app_id
         WHERE d.status = 'success'
       )
       SELECT slug, version FROM ranked
       WHERE rn > ?1
         AND (active_deploy_id IS NULL OR deploy_id != active_deploy_id)
       ORDER BY version ASC
       LIMIT ?2`,
    )
      .bind(KEEP_VERSIONS, MAX_VERSION_PRUNES)
      .all<{ slug: string; version: number }>();

    for (const row of prunable.results ?? []) {
      const deleted = await purgePrefix(r2, `apps/${row.slug}/v${row.version}/`).catch(() => 0);
      result.objectsDeleted += deleted;
      if (deleted > 0) result.versionsPruned += 1;
    }
  } catch (err) {
    console.error('[cron:prune-storage] version pruning failed', err);
  }

  // ── 2. Expired slug-rename leftovers ────────────────────────────────────────
  try {
    const nowIso = new Date().toISOString();
    const expired = await env.DB.prepare(
      `SELECT id, old_slug AS oldSlug FROM app_slug_redirects WHERE expires_at < ?1 LIMIT ?2`,
    )
      .bind(nowIso, MAX_ALIAS_PRUNES)
      .all<{ id: string; oldSlug: string }>();

    for (const row of expired.results ?? []) {
      result.objectsDeleted += await purgePrefix(r2, `apps/${row.oldSlug}/`).catch(() => 0);
      await env.CACHE.delete(`apps:${row.oldSlug}:redirect`).catch(() => {});
      await env.DB.prepare(`DELETE FROM app_slug_redirects WHERE id = ?1`)
        .bind(row.id)
        .run()
        .catch(() => {});
      result.aliasesPruned += 1;
    }
  } catch (err) {
    console.error('[cron:prune-storage] alias pruning failed', err);
  }

  console.log(
    `[cron:prune-storage] versions=${result.versionsPruned} aliases=${result.aliasesPruned} objects=${result.objectsDeleted}`,
  );
  return result;
}
