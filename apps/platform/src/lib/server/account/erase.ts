/**
 * Account erasure — the GDPR/right-to-be-forgotten sweep for "the most private
 * marketplace". Deletes EVERYTHING a user owns across D1 + R2 + KV, then the
 * user row + auth sessions, and NEVER touches another user's rows.
 *
 * CONTROLLER DEVIATION (vs task-4.1 brief): there is no `PRAGMA foreign_keys=ON`
 * in the codebase and Cloudflare D1 does not reliably enforce FK constraints, so
 * a DB-level `ON DELETE CASCADE` would silently never fire. The cascade is done
 * here at the APPLICATION level instead: deleting a parent explicitly sweeps its
 * children (app → its child rows + R2 + KV; drop → versions/reports + linked
 * collection; collection → submissions; user → every user-keyed row + sessions).
 *
 * ZERO-KNOWLEDGE: we delete opaque ciphertext (drop R2 objects, sealed
 * collection blobs) by id/prefix. We never read or decrypt content.
 *
 * Deps shape mirrors the drops/collections services: an explicit
 * `{ db, r2?, kv? }` injection (Cloudflare bindings), so this is directly
 * unit-testable with fakes — exactly like moderation-actions.ts takes `env`.
 */
import type { D1Database, R2Bucket, KVNamespace } from '@cloudflare/workers-types';
import { purgeDropObjects } from '$server/drops/r2-purge';

export interface EraseAccountDeps {
  db: D1Database;
  /** APPS bucket — holds both `apps/<slug>/...` and `drops/<id>/...` objects. */
  r2?: R2Bucket;
  /** CACHE namespace — `apps:{slug}:*` + `drops:{id}:state` keys. */
  kv?: KVNamespace;
}

export interface EraseAccountResult {
  apps: number;
  drops: number;
  collections: number;
  /** Total R2 objects physically deleted (app artefacts + drop ciphertext). */
  files: number;
}

/** KV keys written per app slug (deploy/kv-write.ts). `:profile`/`:kind-profile`
 *  self-expire, but we delete them too so nothing lingers post-erasure. */
export function appKvKeys(slug: string): string[] {
  return [
    `apps:${slug}:meta`,
    `apps:${slug}:active`,
    `apps:${slug}:csp`,
    `apps:${slug}:wrap`,
    `apps:${slug}:suspended`,
    `apps:${slug}:profile`,
    `apps:${slug}:kind-profile`,
    `apps:${slug}:shippie-json`,
  ];
}

/** Physically delete every R2 object under a prefix. Idempotent. */
export async function purgePrefix(r2: R2Bucket, prefix: string): Promise<number> {
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const listing = await r2.list({ prefix, cursor });
    const keys = listing.objects.map((o) => o.key);
    if (keys.length > 0) {
      await r2.delete(keys);
      deleted += keys.length;
    }
    cursor = listing.truncated ? listing.cursor : undefined;
  } while (cursor);
  return deleted;
}

/**
 * Erase every trace of `userId`. Returns counts of the top-level entities
 * removed plus total R2 objects deleted. Safe to call more than once
 * (idempotent): a second run finds nothing and returns zeroes.
 */
export async function eraseAccount(
  deps: EraseAccountDeps,
  userId: string,
): Promise<EraseAccountResult> {
  const { db, r2, kv } = deps;
  if (!userId) return { apps: 0, drops: 0, collections: 0, files: 0 };

  let filesDeleted = 0;

  // ── 1. Owned APPS — R2 prefix + KV keys + D1 rows (children swept explicitly,
  //       since D1 won't run the FK cascade) ─────────────────────────────────
  const apps = (
    await db
      .prepare(`SELECT id, slug FROM apps WHERE maker_id = ?`)
      .bind(userId)
      .all<{ id: string; slug: string }>()
  ).results ?? [];

  for (const app of apps) {
    if (r2) filesDeleted += await purgePrefix(r2, `apps/${app.slug}/`).catch(() => 0);
    // Cloud-function bundles are keyed by bundle_r2_key and live OUTSIDE the
    // apps/<slug>/ prefix, so the prefix purge above misses them. Delete each
    // explicitly or the (encrypted) maker code bundle would survive erasure.
    if (r2) {
      const bundles =
        (
          await db
            .prepare(`SELECT bundle_r2_key FROM function_deployments WHERE app_id = ?`)
            .bind(app.id)
            .all<{ bundle_r2_key: string }>()
            .catch(() => ({ results: [] as { bundle_r2_key: string }[] }))
        ).results ?? [];
      for (const b of bundles) {
        if (b.bundle_r2_key) {
          await r2.delete(b.bundle_r2_key).catch(() => {});
          filesDeleted += 1;
        }
      }
    }
    if (kv) {
      for (const key of appKvKeys(app.slug)) {
        await kv.delete(key).catch(() => {});
      }
    }
    // Child rows keyed on app_id. These have `ON DELETE CASCADE` in the Drizzle
    // schema, but D1 doesn't enforce it — so delete them explicitly.
    const appChildTables = [
      'deploys',
      'deploy_scan_outcomes',
      'app_packages',
      'app_permissions',
      'app_data',
      'app_files',
      'app_sessions',
      'app_ratings',
      'app_access',
      'app_invites',
      'app_reports',
      'app_events',
      'app_external_domains',
      'app_feeds',
      'app_slug_aliases',
      'app_slug_redirects',
      'analytics_events',
      'app_visits_daily',
      'feedback_items',
      'feedback_votes',
      'push_subscriptions',
      'proof_events',
      // Cloud functions: encrypted secrets, deployment rows, and per-call logs
      // for the user's owned apps. Their R2 bundles are purged above.
      'function_deployments',
      'function_secrets',
      'function_logs',
      'compliance_checks',
      'privacy_manifests',
      'account_deletion_requests',
      'oauth_clients',
      'oauth_consents',
      'oauth_authorization_codes',
      'ios_verify_kits',
      'ios_signing_verifications',
      'native_bundles',
      'custom_domains',
      'app_signing_configs',
    ];
    for (const table of appChildTables) {
      await db.prepare(`DELETE FROM ${table} WHERE app_id = ?`).bind(app.id).run().catch(() => {});
    }
    await db.prepare(`DELETE FROM apps WHERE id = ?`).bind(app.id).run();
  }

  // ── 2. Owned DROPS — R2 ciphertext + KV state + D1 rows + linked collection ─
  const drops = (
    await db
      .prepare(`SELECT id, collection_id FROM drops WHERE owner_user_id = ?`)
      .bind(userId)
      .all<{ id: string; collection_id: string | null }>()
  ).results ?? [];

  const linkedCollectionIds = new Set<string>();
  for (const drop of drops) {
    if (r2) filesDeleted += await purgeDropObjects({ r2, db, dropId: drop.id }).catch(() => 0);
    if (kv) await kv.delete(`drops:${drop.id}:state`).catch(() => {});
    await db.prepare(`DELETE FROM drop_versions WHERE drop_id = ?`).bind(drop.id).run().catch(() => {});
    await db.prepare(`DELETE FROM drop_reports WHERE drop_id = ?`).bind(drop.id).run().catch(() => {});
    await db.prepare(`DELETE FROM drops WHERE id = ?`).bind(drop.id).run();
    if (drop.collection_id) linkedCollectionIds.add(drop.collection_id);
  }

  // ── 3. Owned COLLECTIONS (+ any linked from the user's drops) + submissions ─
  const ownedCollections = (
    await db
      .prepare(`SELECT id FROM collections WHERE owner_user_id = ?`)
      .bind(userId)
      .all<{ id: string }>()
  ).results ?? [];
  const collectionIds = new Set<string>(ownedCollections.map((c) => c.id));
  for (const id of linkedCollectionIds) collectionIds.add(id);

  for (const id of collectionIds) {
    await db
      .prepare(`DELETE FROM collection_submissions WHERE collection_id = ?`)
      .bind(id)
      .run()
      .catch(() => {});
    await db.prepare(`DELETE FROM collections WHERE id = ?`).bind(id).run().catch(() => {});
  }

  // ── 4a. iOS verify kits issued to this user — the app_id-scoped rows are
  //        already swept per-app above; delete any remaining kits by issued_to.
  //        store_account_credentials is polymorphic (subject_type/subject_id) —
  //        sweep user-scoped rows, then app-scoped rows for the user's own apps.
  await db
    .prepare(`DELETE FROM ios_verify_kits WHERE issued_to = ?`)
    .bind(userId)
    .run()
    .catch(() => {});

  // Delete user-scoped credentials (subject_type = 'user', subject_id = userId).
  await db
    .prepare(`DELETE FROM store_account_credentials WHERE subject_id = ? AND subject_type = 'user'`)
    .bind(userId)
    .run()
    .catch(() => {});

  // Delete app-scoped credentials for this user's owned apps.
  if (apps.length > 0) {
    const appIds = apps.map((a) => a.id);
    for (const appId of appIds) {
      await db
        .prepare(`DELETE FROM store_account_credentials WHERE subject_id = ? AND subject_type = 'app'`)
        .bind(appId)
        .run()
        .catch(() => {});
    }
  }

  // ── 4b. Owned VENUES — sweep child rows (venue_hubs, venue_sessions) then
  //        the venue rows themselves. Keyed by organiser_user_id.
  const venueRows = (
    await db
      .prepare(`SELECT id FROM venues WHERE organiser_user_id = ?`)
      .bind(userId)
      .all<{ id: string }>()
  ).results ?? [];

  for (const venue of venueRows) {
    await db
      .prepare(`DELETE FROM venue_hubs WHERE venue_id = ?`)
      .bind(venue.id)
      .run()
      .catch(() => {});
    await db
      .prepare(`DELETE FROM venue_sessions WHERE venue_id = ?`)
      .bind(venue.id)
      .run()
      .catch(() => {});
    await db.prepare(`DELETE FROM venues WHERE id = ?`).bind(venue.id).run().catch(() => {});
  }

  // ── 4c. Owned SPACES — sweep child rows (space_join_tokens, space_apps,
  //        space_audit_log) then the space rows themselves. Keyed by created_by.
  const spaceRows = (
    await db
      .prepare(`SELECT id FROM spaces WHERE created_by = ?`)
      .bind(userId)
      .all<{ id: string }>()
  ).results ?? [];

  for (const space of spaceRows) {
    await db
      .prepare(`DELETE FROM space_join_tokens WHERE space_id = ?`)
      .bind(space.id)
      .run()
      .catch(() => {});
    await db
      .prepare(`DELETE FROM space_apps WHERE space_id = ?`)
      .bind(space.id)
      .run()
      .catch(() => {});
    await db
      .prepare(`DELETE FROM space_audit_log WHERE space_id = ?`)
      .bind(space.id)
      .run()
      .catch(() => {});
    await db.prepare(`DELETE FROM spaces WHERE id = ?`).bind(space.id).run().catch(() => {});
  }

  // ── 5. Remaining USER-keyed rows (data the user owns that isn't app/drop/
  //       collection scoped) + sessions. Each table is deleted by its real
  //       user-id column. Audit/actor REFERENCE rows (audit_log.actor_user_id,
  //       app_reports.reviewed_by, apps.suspended_by, …) are deliberately left:
  //       they belong to other entities and just point at this user. ──────────
  const userKeyedDeletes: Array<{ table: string; col: string }> = [
    { table: 'sessions', col: 'user_id' },
    { table: 'accounts', col: 'user_id' },
    { table: 'cli_device_codes', col: 'user_id' },
    { table: 'cli_tokens', col: 'user_id' },
    { table: 'push_subscriptions', col: 'user_id' },
    { table: 'app_ratings', col: 'user_id' },
    { table: 'app_data', col: 'user_id' },
    { table: 'app_files', col: 'user_id' },
    { table: 'app_sessions', col: 'user_id' },
    { table: 'app_access', col: 'user_id' },
    { table: 'feedback_votes', col: 'user_id' },
    { table: 'user_dock', col: 'user_id' },
    { table: '_shippie_agent_audit', col: 'user_id' },
    { table: 'organization_members', col: 'user_id' },
    { table: 'oauth_consents', col: 'user_id' },
    { table: 'oauth_authorization_codes', col: 'user_id' },
    { table: 'github_installations', col: 'user_id' },
    { table: 'account_deletion_requests', col: 'user_id' },
  ];
  for (const { table, col } of userKeyedDeletes) {
    await db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).bind(userId).run().catch(() => {});
  }

  // ── 5. Anonymize CROSS-ENTITY reference columns that point AT this user but
  //       belong to rows owned by OTHER entities. The schema declares
  //       onDelete:'set null' for all of these; D1 won't auto-apply it, so we
  //       do it here. Rows are kept — only the user-id reference is NULLed.
  //       Each UPDATE is crash-tolerant (.catch) in case a table doesn't exist
  //       in the current migration state, consistent with the owned-data sweeps.
  const crossEntityNulls: Array<{ table: string; col: string }> = [
    { table: 'analytics_events', col: 'user_id' },
    { table: 'app_reports', col: 'reporter_user_id' },
    { table: 'app_reports', col: 'reviewed_by' },
    { table: 'feedback_items', col: 'user_id' },
    { table: 'function_logs', col: 'user_id' },
    { table: 'space_audit_log', col: 'actor_id' },
    { table: 'apps', col: 'suspended_by' },
    { table: 'apps', col: 'trial_claimed_by' },
  ];
  for (const { table, col } of crossEntityNulls) {
    await db
      .prepare(`UPDATE ${table} SET ${col} = NULL WHERE ${col} = ?`)
      .bind(userId)
      .run()
      .catch(() => {});
  }

  // ── 6. The user row itself ─────────────────────────────────────────────────
  await db.prepare(`DELETE FROM users WHERE id = ?`).bind(userId).run();

  return {
    apps: apps.length,
    drops: drops.length,
    collections: collectionIds.size,
    files: filesDeleted,
  };
}
