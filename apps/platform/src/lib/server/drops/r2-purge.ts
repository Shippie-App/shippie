import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

/**
 * Physically delete every R2 object belonging to a Drop, across all its
 * versions. Drops store assets under each `drop_versions.storage_prefix`.
 * Returns the number of objects deleted. Safe to call repeatedly (idempotent).
 */
export async function purgeDropObjects(input: {
  r2: R2Bucket;
  db: D1Database;
  dropId: string;
}): Promise<number> {
  const rows = await input.db
    .prepare(`SELECT storage_prefix FROM drop_versions WHERE drop_id = ?`)
    .bind(input.dropId)
    .all<{ storage_prefix: string }>();
  const prefixes = (rows.results ?? []).map((r) => r.storage_prefix);
  let deleted = 0;
  for (const prefix of prefixes) {
    let cursor: string | undefined;
    do {
      const listing = await input.r2.list({ prefix, cursor });
      const keys = listing.objects.map((o) => o.key);
      if (keys.length > 0) {
        await input.r2.delete(keys);
        deleted += keys.length;
      }
      cursor = listing.truncated ? listing.cursor : undefined;
    } while (cursor);
  }
  return deleted;
}
