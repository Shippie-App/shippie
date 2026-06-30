/**
 * Admin → Safety read queries.
 *
 * One place to answer "is anything malicious happening on my platform?" by
 * aggregating every abuse signal Shippie already records:
 *   - drop_reports      (open abuse reports on drops)
 *   - app_reports       (open abuse reports on apps)
 *   - feedback_items    (open / flagged moderation items)
 *   - drops             (scan-blocked + suspended)
 *   - apps              (suspended / archived)
 *   - csp_reports       (CSP violations on hardened Drop sandboxes)
 *
 * ZERO-KNOWLEDGE BOUNDARY — every query here is METADATA ONLY. We select
 * counts, ids, states, reasons, directives and timestamps. We NEVER select a
 * drop's files/blob, a sealed drop's ciphertext, a shareable drop's body, or a
 * feedback item's free-text body. The dashboard can show that a drop was
 * reported or that a CSP rule fired; it cannot read drop contents.
 *
 * Implemented against the raw D1 binding (`db.prepare(...)`) rather than the
 * drizzle barrel, matching /admin/drops — the drops/csp tables live outside the
 * schema barrel. Tests pass a fake D1.
 */
import type { D1Database } from '@cloudflare/workers-types';

export interface SafetySummary {
  openDropReports: number;
  openAppReports: number;
  openFeedback: number;
  scanBlockedDrops: number;
  suspendedDrops: number;
  suspendedApps: number;
  archivedApps: number;
  cspViolations24h: number;
  cspViolations7d: number;
}

export type SafetySignalType =
  | 'drop_report'
  | 'app_report'
  | 'feedback'
  | 'scan_block'
  | 'drop_suspended'
  | 'app_suspended'
  | 'csp_violation';

export interface SafetySignal {
  type: SafetySignalType;
  /** Primary reference id (report id, drop id, app id, feedback id, csp id). */
  refId: string;
  /** Secondary subject id where the ref points at a child row (e.g. report → drop/app). */
  subjectId: string | null;
  /** Short metadata: reason / directive / scan verdict / status — never content. */
  reason: string | null;
  /** ISO timestamp; newest first across all signal types. */
  when: string;
}

const EMPTY_SUMMARY: SafetySummary = {
  openDropReports: 0,
  openAppReports: 0,
  openFeedback: 0,
  scanBlockedDrops: 0,
  suspendedDrops: 0,
  suspendedApps: 0,
  archivedApps: 0,
  cspViolations24h: 0,
  cspViolations7d: 0,
};

function num(row: { c?: number | null } | null | undefined): number {
  return Number(row?.c ?? 0);
}

/**
 * Counts of every open / active abuse signal. Resilient: if any single table is
 * missing (fresh DB, mid-migration) that count falls back to 0 rather than
 * failing the whole view.
 */
export async function safetySummary({ db }: { db: D1Database }): Promise<SafetySummary> {
  const now = Date.now();
  const since24h = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const since7d = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();

  const count = async (sql: string, ...binds: unknown[]): Promise<number> => {
    try {
      const row = await db
        .prepare(sql)
        .bind(...binds)
        .first<{ c: number }>();
      return num(row);
    } catch {
      return 0;
    }
  };

  const [
    openDropReports,
    openAppReports,
    openFeedback,
    scanBlockedDrops,
    suspendedDrops,
    suspendedApps,
    archivedApps,
    cspViolations24h,
    cspViolations7d,
  ] = await Promise.all([
    count(`SELECT COUNT(*) AS c FROM drop_reports WHERE status = 'open'`),
    count(`SELECT COUNT(*) AS c FROM app_reports WHERE status = 'open'`),
    count(`SELECT COUNT(*) AS c FROM feedback_items WHERE status IN ('open', 'flagged')`),
    count(`SELECT COUNT(*) AS c FROM drops WHERE scan_status = 'blocked'`),
    count(`SELECT COUNT(*) AS c FROM drops WHERE state = 'suspended'`),
    count(`SELECT COUNT(*) AS c FROM apps WHERE suspended_at IS NOT NULL`),
    count(`SELECT COUNT(*) AS c FROM apps WHERE is_archived = 1`),
    count(`SELECT COUNT(*) AS c FROM csp_reports WHERE created_at >= ?`, since24h),
    count(`SELECT COUNT(*) AS c FROM csp_reports WHERE created_at >= ?`, since7d),
  ]);

  return {
    ...EMPTY_SUMMARY,
    openDropReports,
    openAppReports,
    openFeedback,
    scanBlockedDrops,
    suspendedDrops,
    suspendedApps,
    archivedApps,
    cspViolations24h,
    cspViolations7d,
  };
}

/**
 * A unified, newest-first recent-events stream across every signal source.
 * METADATA ONLY (ids / reasons / directives / timestamps). We pull a bounded
 * slice from each source then merge + sort + cap in JS, so one noisy source
 * can't crowd the others out of the query.
 */
export async function recentSignals({
  db,
  limit = 50,
}: {
  db: D1Database;
  limit?: number;
}): Promise<SafetySignal[]> {
  const perSource = Math.min(Math.max(limit, 1), 200);

  const safe = async <T>(sql: string, map: (rows: T[]) => SafetySignal[]): Promise<SafetySignal[]> => {
    try {
      const res = await db.prepare(sql).bind(perSource).all<T>();
      return map(res.results ?? []);
    } catch {
      return [];
    }
  };

  const groups = await Promise.all([
    safe<{ id: string; drop_id: string; reason: string | null; created_at: string }>(
      `SELECT id, drop_id, reason, created_at FROM drop_reports WHERE status = 'open' ORDER BY created_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'drop_report',
          refId: r.id,
          subjectId: r.drop_id,
          reason: r.reason,
          when: r.created_at,
        })),
    ),
    safe<{ id: string; app_id: string; reason: string | null; created_at: string }>(
      `SELECT id, app_id, reason, created_at FROM app_reports WHERE status = 'open' ORDER BY created_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'app_report',
          refId: r.id,
          subjectId: r.app_id,
          reason: r.reason,
          when: r.created_at,
        })),
    ),
    safe<{ id: string; app_id: string; type: string | null; created_at: string }>(
      `SELECT id, app_id, type, created_at FROM feedback_items WHERE status IN ('open', 'flagged') ORDER BY created_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'feedback',
          refId: r.id,
          subjectId: r.app_id,
          reason: r.type,
          when: r.created_at,
        })),
    ),
    safe<{ id: string; created_at: string }>(
      `SELECT id, created_at FROM drops WHERE scan_status = 'blocked' ORDER BY created_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'scan_block',
          refId: r.id,
          subjectId: r.id,
          reason: 'scan blocked',
          when: r.created_at,
        })),
    ),
    safe<{ id: string; suspension_reason: string | null; suspended_at: string | null; created_at: string }>(
      `SELECT id, suspension_reason, suspended_at, created_at FROM drops WHERE state = 'suspended' ORDER BY COALESCE(suspended_at, created_at) DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'drop_suspended',
          refId: r.id,
          subjectId: r.id,
          reason: r.suspension_reason ?? 'suspended',
          when: r.suspended_at ?? r.created_at,
        })),
    ),
    safe<{ id: string; suspension_reason: string | null; suspended_at: string | null }>(
      `SELECT id, suspension_reason, suspended_at FROM apps WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'app_suspended',
          refId: r.id,
          subjectId: r.id,
          reason: r.suspension_reason ?? 'suspended',
          when: r.suspended_at ?? '',
        })),
    ),
    safe<{ id: string; drop_id: string | null; violated_directive: string | null; created_at: string }>(
      `SELECT id, drop_id, violated_directive, created_at FROM csp_reports ORDER BY created_at DESC LIMIT ?`,
      (rows) =>
        rows.map((r) => ({
          type: 'csp_violation',
          refId: r.id,
          subjectId: r.drop_id,
          reason: r.violated_directive ?? 'csp violation',
          when: r.created_at,
        })),
    ),
  ]);

  return groups
    .flat()
    .sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0))
    .slice(0, limit);
}
