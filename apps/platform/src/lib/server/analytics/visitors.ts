/**
 * Read side of the anonymous per-app visitor insight (app_visits_daily).
 *
 * Everything here is aggregate-only and privacy-preserving — there is no PII in
 * the table. "Unique visitors" counts a distinct daily-salted hash; because the
 * salt rotates daily, a person returning across N days counts once per day
 * (surfaced as visitor-days), which is the privacy-preserving definition.
 */
import type { D1Database } from '@cloudflare/workers-types';

export interface VisitorSplit {
  label: string;
  visitors: number;
}

export interface AppVisitorInsight {
  /** Distinct visitor-days over the range (privacy-preserving unique count). */
  uniqueVisitors: number;
  deviceSplit: VisitorSplit[];
  browserSplit: VisitorSplit[];
  daily: Array<{ day: string; visitors: number }>;
}

export function emptyVisitorInsight(): AppVisitorInsight {
  return { uniqueVisitors: 0, deviceSplit: [], browserSplit: [], daily: [] };
}

function sinceDay(rangeDays: number): string {
  const ms = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

export async function appVisitorInsight(opts: {
  db: D1Database;
  appId: string;
  rangeDays?: number;
}): Promise<AppVisitorInsight> {
  const { db, appId } = opts;
  const since = sinceDay(opts.rangeDays ?? 30);
  try {
    const uniq = await db
      .prepare(
        `SELECT COUNT(DISTINCT visitor_hash) AS n FROM app_visits_daily WHERE app_id = ? AND day >= ?`,
      )
      .bind(appId, since)
      .first<{ n: number }>();

    const device = await db
      .prepare(
        `SELECT device_class AS label, COUNT(DISTINCT visitor_hash) AS visitors
           FROM app_visits_daily WHERE app_id = ? AND day >= ?
           GROUP BY device_class ORDER BY visitors DESC`,
      )
      .bind(appId, since)
      .all<{ label: string; visitors: number }>();

    const browser = await db
      .prepare(
        `SELECT browser_class AS label, COUNT(DISTINCT visitor_hash) AS visitors
           FROM app_visits_daily WHERE app_id = ? AND day >= ?
           GROUP BY browser_class ORDER BY visitors DESC`,
      )
      .bind(appId, since)
      .all<{ label: string; visitors: number }>();

    const daily = await db
      .prepare(
        `SELECT day, COUNT(DISTINCT visitor_hash) AS visitors
           FROM app_visits_daily WHERE app_id = ? AND day >= ?
           GROUP BY day ORDER BY day ASC`,
      )
      .bind(appId, since)
      .all<{ day: string; visitors: number }>();

    return {
      uniqueVisitors: uniq?.n ?? 0,
      deviceSplit: device.results ?? [],
      browserSplit: browser.results ?? [],
      daily: daily.results ?? [],
    };
  } catch (err) {
    // Table missing on a fresh D1 (migration not yet applied) → empty, not 500.
    console.warn('[analytics:visitors] read failed; returning empty', err);
    return emptyVisitorInsight();
  }
}
