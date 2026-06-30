/**
 * reap-trials cron — runs hourly.
 *
 * Archives trial apps whose 24h TTL has elapsed and reclaims their storage:
 * the R2 prefixes (app bundle + icons) and every `apps:{slug}:*` KV key. Trials
 * are the highest-churn app class (24h TTL), so leaving their bytes behind was
 * the single largest accumulating storage leak.
 *
 * Idempotent: archived apps are skipped on the next pass; R2/KV deletes are
 * best-effort and safe to retry.
 */
import { and, eq, lt } from 'drizzle-orm';
import { getDrizzleClient, schema } from '../db/client';
import { appKvKeys, purgePrefix } from '../account/erase';
import type { D1Database, KVNamespace, R2Bucket } from '@cloudflare/workers-types';

export interface ReapTrialsEnv {
  DB: D1Database;
  CACHE: KVNamespace;
  /** APPS bucket — holds apps/<slug>/... and app-icons/<id>/... objects. */
  APPS?: R2Bucket;
}

export interface ReapTrialsResult {
  archived: number;
  slugs: string[];
  errors: Array<{ slug: string; reason: string }>;
}

const PAGE_SIZE = 200;

export async function reapTrials(env: ReapTrialsEnv): Promise<ReapTrialsResult> {
  const db = getDrizzleClient(env.DB);
  const now = new Date().toISOString();
  const result: ReapTrialsResult = { archived: 0, slugs: [], errors: [] };

  const expired = await db
    .select({ id: schema.apps.id, slug: schema.apps.slug })
    .from(schema.apps)
    .where(
      and(
        eq(schema.apps.isTrial, true),
        eq(schema.apps.isArchived, false),
        lt(schema.apps.trialUntil, now),
      ),
    )
    .limit(PAGE_SIZE);

  for (const row of expired) {
    try {
      // Reclaim storage FIRST, then archive. The select only revisits apps with
      // isArchived=false, so if a worker dies between these steps the D1 archive
      // (the LAST write) simply didn't happen and the app is retried next tick —
      // whereas archiving first then dying would orphan the R2/KV bytes forever.
      if (env.APPS) {
        await purgePrefix(env.APPS, `apps/${row.slug}/`).catch(() => 0);
        await purgePrefix(env.APPS, `app-icons/${row.id}/`).catch(() => 0);
      }
      // Delete the full apps:{slug}:* KV set (not just :active), so nothing lingers.
      for (const key of appKvKeys(row.slug)) {
        await env.CACHE.delete(key).catch(() => {});
      }

      await db
        .update(schema.apps)
        .set({
          isArchived: true,
          takedownReason: 'trial_expired',
          updatedAt: now,
        })
        .where(eq(schema.apps.id, row.id));

      result.archived += 1;
      result.slugs.push(row.slug);
    } catch (err) {
      result.errors.push({ slug: row.slug, reason: (err as Error).message });
    }
  }

  console.log(
    `[cron:reap-trials] archived=${result.archived} errors=${result.errors.length}`,
  );
  return result;
}
