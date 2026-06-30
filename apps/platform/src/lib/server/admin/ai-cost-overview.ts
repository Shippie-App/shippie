/**
 * AI cost aggregator — tracks spend, call volume, cache performance, and
 * ingestion costs across all AI routes.
 *
 * router.ts writes to ai_usage_events (recordUsage) and ai_source_events
 * (recordAiSourceEvent), and reads ai_usage_events for budgetAllows() daily
 * cap enforcement. This module provides the admin reporting layer.
 *
 * Kept in its own module (not a route file) so it can be unit-tested
 * independently of SvelteKit's route loader machinery.
 */

export interface AiSpendWindow {
  usd: number;
  calls: number;
}

export interface AiByRouteRow {
  routeKey: string;
  calls: number;
  usd: number;
}

export interface AiByModelRow {
  modelId: string;
  calls: number;
  usd: number;
}

export interface AiByAppRow {
  appSlug: string;
  calls: number;
  usd: number;
}

export interface AiDailyRow {
  day: string;
  calls: number;
  usd: number;
}

export interface AiSourceRow {
  sourceKind: string;
  events: number;
  itemsNew: number;
  usd: number;
}

export interface AiCostOverview {
  /** Spend + call counts for rolling windows. */
  today: AiSpendWindow;
  last7d: AiSpendWindow;
  last30d: AiSpendWindow;
  allTime: AiSpendWindow;
  /** Spend by route key, descending by USD. Capped at 20 rows. */
  byRoute: AiByRouteRow[];
  /** Spend by model, descending by USD. Capped at 20 rows. */
  byModel: AiByModelRow[];
  /** Spend by app slug, descending by USD. Capped at 20 rows. */
  byApp: AiByAppRow[];
  /** Daily spend for the last 30 days, ascending by date. */
  daily: AiDailyRow[];
  /**
   * Cache-hit rate (0–1) over the last 7 days.
   * Derived from AVG(cache_hit) where cache_hit is 0 or 1.
   */
  cacheHitRate: number;
  /**
   * Average latency in ms over non-cached rows in the last 7 days.
   * Null when there are no qualifying rows.
   */
  avgLatencyMs: number | null;
  /** Source ingestion summary for the last 30 days (e.g. cannon-news). */
  sources: AiSourceRow[];
}

// D1 binding type — minimal interface matching the raw D1 API used elsewhere
// in the admin surface (see vault-overview.ts).
interface D1Like {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
    };
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
  };
}

type WindowRow = { calls: number; usd: number };
type CacheRow = { rate: number | null };
type LatencyRow = { ms: number | null };
type ByRouteRaw = { route_key: string | null; calls: number; usd: number };
type ByModelRaw = { model_id: string | null; calls: number; usd: number };
type ByAppRaw = { app_slug: string | null; calls: number; usd: number };
type DailyRaw = { d: string; calls: number; usd: number };
type SourceRaw = {
  source_kind: string | null;
  events: number;
  items_new: number;
  usd: number;
};

export async function aiCostOverview(db: D1Like): Promise<AiCostOverview> {
  const [
    todayRow,
    last7dRow,
    last30dRow,
    allTimeRow,
    byRouteResult,
    byModelResult,
    byAppResult,
    dailyResult,
    cacheRow,
    latencyRow,
    sourcesResult,
  ] = await Promise.all([
    // Today's spend
    db
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         WHERE created_at >= datetime('now','start of day')`,
      )
      .first<WindowRow>(),

    // Last 7 days
    db
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         WHERE created_at >= datetime('now','-7 days')`,
      )
      .first<WindowRow>(),

    // Last 30 days
    db
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         WHERE created_at >= datetime('now','-30 days')`,
      )
      .first<WindowRow>(),

    // All time
    db
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events`,
      )
      .first<WindowRow>(),

    // By route (top 20 by spend)
    db
      .prepare(
        `SELECT route_key, COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         GROUP BY route_key
         ORDER BY usd DESC
         LIMIT 20`,
      )
      .all<ByRouteRaw>(),

    // By model (top 20 by spend)
    db
      .prepare(
        `SELECT model_id, COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         GROUP BY model_id
         ORDER BY usd DESC
         LIMIT 20`,
      )
      .all<ByModelRaw>(),

    // By app (top 20 by spend)
    db
      .prepare(
        `SELECT app_slug, COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         GROUP BY app_slug
         ORDER BY usd DESC
         LIMIT 20`,
      )
      .all<ByAppRaw>(),

    // Daily shape — last 30 days
    db
      .prepare(
        `SELECT date(created_at) AS d, COUNT(*) AS calls, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_usage_events
         WHERE created_at >= datetime('now','-30 days')
         GROUP BY d
         ORDER BY d`,
      )
      .all<DailyRaw>(),

    // Cache-hit rate over last 7 days
    db
      .prepare(
        `SELECT AVG(cache_hit) AS rate
         FROM ai_usage_events
         WHERE created_at >= datetime('now','-7 days')`,
      )
      .first<CacheRow>(),

    // Avg latency over non-cached rows last 7 days
    db
      .prepare(
        `SELECT AVG(latency_ms) AS ms
         FROM ai_usage_events
         WHERE created_at >= datetime('now','-7 days')
           AND cache_hit = 0`,
      )
      .first<LatencyRow>(),

    // Source ingestion summary — last 30 days
    db
      .prepare(
        `SELECT source_kind, COUNT(*) AS events, COALESCE(SUM(items_new),0) AS items_new, COALESCE(SUM(estimated_usd),0) AS usd
         FROM ai_source_events
         WHERE created_at >= datetime('now','-30 days')
         GROUP BY source_kind
         ORDER BY usd DESC`,
      )
      .all<SourceRaw>(),
  ]);

  return {
    today: {
      usd: Number(todayRow?.usd ?? 0),
      calls: Number(todayRow?.calls ?? 0),
    },
    last7d: {
      usd: Number(last7dRow?.usd ?? 0),
      calls: Number(last7dRow?.calls ?? 0),
    },
    last30d: {
      usd: Number(last30dRow?.usd ?? 0),
      calls: Number(last30dRow?.calls ?? 0),
    },
    allTime: {
      usd: Number(allTimeRow?.usd ?? 0),
      calls: Number(allTimeRow?.calls ?? 0),
    },
    byRoute: (byRouteResult.results ?? []).map((r) => ({
      routeKey: r.route_key ?? '(unknown)',
      calls: Number(r.calls ?? 0),
      usd: Number(r.usd ?? 0),
    })),
    byModel: (byModelResult.results ?? []).map((r) => ({
      modelId: r.model_id ?? '(unknown)',
      calls: Number(r.calls ?? 0),
      usd: Number(r.usd ?? 0),
    })),
    byApp: (byAppResult.results ?? []).map((r) => ({
      appSlug: r.app_slug ?? '(none)',
      calls: Number(r.calls ?? 0),
      usd: Number(r.usd ?? 0),
    })),
    daily: (dailyResult.results ?? []).map((r) => ({
      day: r.d,
      calls: Number(r.calls ?? 0),
      usd: Number(r.usd ?? 0),
    })),
    cacheHitRate: Number(cacheRow?.rate ?? 0),
    avgLatencyMs: latencyRow?.ms != null ? Number(latencyRow.ms) : null,
    sources: (sourcesResult.results ?? []).map((r) => ({
      sourceKind: r.source_kind ?? '(unknown)',
      events: Number(r.events ?? 0),
      itemsNew: Number(r.items_new ?? 0),
      usd: Number(r.usd ?? 0),
    })),
  };
}
