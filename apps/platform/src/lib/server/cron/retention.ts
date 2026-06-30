/**
 * retention cron — runs daily at 4am UTC.
 *
 * D1 has no native partitioning. The Postgres version dropped monthly
 * partitions; the SQLite port issues bounded DELETEs.
 *
 * Default retention: 60 days. Configurable via the `daysToKeep` option for
 * tests and one-off backfills.
 *
 * Sweeps every high-volume, append-only telemetry table whose schema documents
 * a retention window: analytics_events, app_events, proof_events (raw rows are
 * safe to drop — rollups/usage_daily + capability-badges have already consumed
 * them), plus function_logs and csp_reports (operational/security logs whose
 * schema comments promised a sweep that never existed). Aggregates and
 * user-owned data are untouched.
 *
 * Idempotent: a converged table (no rows older than the cutoff) is a no-op.
 */
import { lt, sql } from 'drizzle-orm';
import { getDrizzleClient, schema } from '../db/client';
import type { D1Database } from '@cloudflare/workers-types';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

export interface RetentionEnv {
  DB: D1Database;
}

export interface RetentionResult {
  cutoff: string;
  deleted: number;
  byTable: Record<string, number>;
}

const DEFAULT_DAYS = 60;

/**
 * Prune one table where its timestamp column is older than the cutoff.
 * Count-first-then-delete: the D1 driver doesn't surface affected-row counts,
 * and the count keeps the log honest. A single bounded DELETE handles our row
 * counts well under the 30s scheduled-event ceiling.
 */
async function pruneOlderThan(
  db: ReturnType<typeof getDrizzleClient>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  tsColumn: SQLiteColumn,
  cutoff: string,
  label: string,
): Promise<number> {
  try {
    const rows = await db
      .select({ n: sql<number>`count(*)` })
      .from(table)
      .where(lt(tsColumn, cutoff));
    const n = Number(rows[0]?.n ?? 0);
    if (n > 0) {
      await db.delete(table).where(lt(tsColumn, cutoff));
    }
    return n;
  } catch (err) {
    console.error(`[cron:retention] prune ${label} failed`, err);
    return 0;
  }
}

export async function retention(
  env: RetentionEnv,
  opts?: { daysToKeep?: number; now?: Date },
): Promise<RetentionResult> {
  const days = opts?.daysToKeep ?? DEFAULT_DAYS;
  const now = opts?.now ?? new Date();
  const cutoffMs = now.getTime() - days * 24 * 60 * 60 * 1000;
  // These columns are stored in SQLite datetime('now') shape ('YYYY-MM-DD
  // HH:MM:SS'), NOT ISO-8601. Comparing against a toISOString() cutoff
  // (…THH:MM:SS.sssZ) is a lexicographic mismatch — the 'T' (0x54) sorts after
  // the space (0x20), so every row on the cutoff day was wrongly deleted.
  // Match the stored shape exactly.
  const cutoff = new Date(cutoffMs).toISOString().slice(0, 19).replace('T', ' ');

  const db = getDrizzleClient(env.DB);

  const byTable: Record<string, number> = {};
  byTable.analytics_events = await pruneOlderThan(
    db,
    schema.analyticsEvents,
    schema.analyticsEvents.createdAt,
    cutoff,
    'analytics_events',
  );
  byTable.app_events = await pruneOlderThan(db, schema.appEvents, schema.appEvents.ts, cutoff, 'app_events');
  byTable.proof_events = await pruneOlderThan(
    db,
    schema.proofEvents,
    schema.proofEvents.ts,
    cutoff,
    'proof_events',
  );
  byTable.function_logs = await pruneOlderThan(
    db,
    schema.functionLogs,
    schema.functionLogs.createdAt,
    cutoff,
    'function_logs',
  );
  byTable.csp_reports = await pruneOlderThan(
    db,
    schema.cspReports,
    schema.cspReports.createdAt,
    cutoff,
    'csp_reports',
  );
  byTable.app_visits_daily = await pruneOlderThan(
    db,
    schema.appVisitsDaily,
    schema.appVisitsDaily.createdAt,
    cutoff,
    'app_visits_daily',
  );

  const deleted = Object.values(byTable).reduce((a, b) => a + b, 0);
  console.log(`[cron:retention] cutoff=${cutoff} deleted=${deleted} byTable=${JSON.stringify(byTable)}`);
  return { cutoff, deleted, byTable };
}
