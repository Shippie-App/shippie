/**
 * Per-app and per-drop analytics drill-down (read-only, privacy-preserving).
 *
 * Mirrors the platform summary shapes (platform-summary.ts / admin analytics
 * +page.server.ts) but scoped to a single app, plus an honest metadata-only
 * overview for a single drop.
 *
 * Privacy invariant — this module surfaces COUNTS and METADATA only:
 *  - never selects `properties` content (only json_extract of a coarse
 *    device_class bucket, same as the platform summary), no raw payloads.
 *  - never selects drop content / blobs / storage bytes — only the row's
 *    own metadata columns and a COUNT join on drop_reports.
 *  - per-app queries are always bound to a single app_id; no cross-app leakage.
 */

export type AppDailyShapeRow = { day: string; events: number; opens: number; installs: number };
export type AppEventMixRow = { eventName: string; count: number };

export type AppAnalytics = {
  totalEvents: number;
  opens: number;
  installs: number;
  anonSessions: number;
  dailyShape: AppDailyShapeRow[];
  eventMix: AppEventMixRow[];
  lastSeen: string | null;
};

export type DropOverview = {
  state: string;
  privacy: string;
  createdAt: string | null;
  expiresAt: string | null;
  versions: number;
  files: number;
  totalBytes: number;
  scanStatus: string;
  openReports: number;
} | null;

import { openEventPredicate } from './open-predicate';

const OPEN_PREDICATE = openEventPredicate();
const INSTALL_PREDICATE = `(lower(event_name) IN ('install_prompt_accepted', 'install_a2hs_accepted') OR lower(event_name) LIKE 'install_%accepted%')`;

const RANGE_MODIFIER = '-30 days';

type SummaryRow = {
  totalEvents: number;
  opens: number;
  installs: number;
  anonSessions: number;
  lastSeen: string | null;
};

/**
 * Aggregate, anonymous analytics for ONE app, scoped by `app_id`.
 * Same metric shapes as the platform summary, never any payload content.
 */
export async function appAnalytics({
  db,
  appId,
  rangeDays = 30,
}: {
  db: D1Database | null | undefined;
  appId: string;
  rangeDays?: number;
}): Promise<AppAnalytics> {
  if (!db || !appId) return emptyAppAnalytics();
  const rangeModifier = rangeDays === 30 ? RANGE_MODIFIER : `-${rangeDays} days`;

  const [summary, daily, eventMix] = await Promise.all([
    db
      .prepare(
        `
      SELECT
        COUNT(*) AS totalEvents,
        SUM(CASE WHEN ${OPEN_PREDICATE} THEN 1 ELSE 0 END) AS opens,
        SUM(CASE WHEN ${INSTALL_PREDICATE} THEN 1 ELSE 0 END) AS installs,
        COUNT(DISTINCT CASE WHEN session_id IS NOT NULL AND session_id != '' THEN session_id END) AS anonSessions,
        MAX(created_at) AS lastSeen
      FROM analytics_events
      WHERE app_id = ?
        AND created_at >= datetime('now', ?)
      `,
      )
      .bind(appId, rangeModifier)
      .first<SummaryRow>(),
    db
      .prepare(
        `
      SELECT
        date(created_at) AS day,
        COUNT(*) AS events,
        SUM(CASE WHEN ${OPEN_PREDICATE} THEN 1 ELSE 0 END) AS opens,
        SUM(CASE WHEN ${INSTALL_PREDICATE} THEN 1 ELSE 0 END) AS installs
      FROM analytics_events
      WHERE app_id = ?
        AND created_at >= datetime('now', ?)
      GROUP BY date(created_at)
      ORDER BY day ASC
      `,
      )
      .bind(appId, rangeModifier)
      .all<AppDailyShapeRow>(),
    db
      .prepare(
        `
      SELECT event_name AS eventName, COUNT(*) AS count
      FROM analytics_events
      WHERE app_id = ?
        AND created_at >= datetime('now', ?)
      GROUP BY event_name
      ORDER BY count DESC, event_name ASC
      LIMIT 12
      `,
      )
      .bind(appId, rangeModifier)
      .all<AppEventMixRow>(),
  ]);

  return {
    totalEvents: Number(summary?.totalEvents ?? 0),
    opens: Number(summary?.opens ?? 0),
    installs: Number(summary?.installs ?? 0),
    anonSessions: Number(summary?.anonSessions ?? 0),
    dailyShape: normalizeDaily(daily?.results),
    eventMix: normalizeMix(eventMix?.results),
    lastSeen: summary?.lastSeen ?? null,
  };
}

/**
 * Metadata-only overview of ONE drop. No content, no blob, no storage bytes
 * read — just the drop's own metadata columns plus version/report counts.
 *
 * NOTE: drops emit no view events and `drops` has no view_count column, so
 * there is intentionally NO view metric here (privacy by default).
 */
export async function dropOverview({
  db,
  dropId,
}: {
  db: D1Database | null | undefined;
  dropId: string;
}): Promise<DropOverview> {
  if (!db || !dropId) return null;

  type Row = {
    state: string;
    privacy: string;
    createdAt: string | null;
    expiresAt: string | null;
    files: number;
    totalBytes: number;
    scanStatus: string;
    versions: number;
    openReports: number;
  };

  const row = await db
    .prepare(
      `
      SELECT
        d.state AS state,
        d.privacy AS privacy,
        d.created_at AS createdAt,
        d.expires_at AS expiresAt,
        d.file_count AS files,
        d.total_bytes AS totalBytes,
        d.scan_status AS scanStatus,
        (SELECT COUNT(*) FROM drop_versions v WHERE v.drop_id = d.id) AS versions,
        (SELECT COUNT(*) FROM drop_reports r WHERE r.drop_id = d.id AND r.status = 'open') AS openReports
      FROM drops d
      WHERE d.id = ?
      `,
    )
    .bind(dropId)
    .first<Row>();

  if (!row) return null;

  return {
    state: String(row.state ?? 'unknown'),
    privacy: String(row.privacy ?? 'unknown'),
    createdAt: row.createdAt ?? null,
    expiresAt: row.expiresAt ?? null,
    versions: Number(row.versions ?? 0),
    files: Number(row.files ?? 0),
    totalBytes: Number(row.totalBytes ?? 0),
    scanStatus: String(row.scanStatus ?? 'unknown'),
    openReports: Number(row.openReports ?? 0),
  };
}

export function emptyAppAnalytics(): AppAnalytics {
  return {
    totalEvents: 0,
    opens: 0,
    installs: 0,
    anonSessions: 0,
    dailyShape: [],
    eventMix: [],
    lastSeen: null,
  };
}

function normalizeDaily(rows: AppDailyShapeRow[] | undefined): AppDailyShapeRow[] {
  return (rows ?? []).map((r) => ({
    day: String(r.day),
    events: Number(r.events ?? 0),
    opens: Number(r.opens ?? 0),
    installs: Number(r.installs ?? 0),
  }));
}

function normalizeMix(rows: AppEventMixRow[] | undefined): AppEventMixRow[] {
  return (rows ?? []).map((r) => ({
    eventName: String(r.eventName),
    count: Number(r.count ?? 0),
  }));
}
