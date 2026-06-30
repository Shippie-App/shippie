/**
 * Unit tests for aiCostOverview().
 *
 * Uses a lightweight fake D1 that routes each prepare(sql) call to a canned
 * response based on SQL content — the same pattern as vault-overview.test.ts.
 *
 * Asserts:
 *  - All eleven queries run and map into the typed AiCostOverview shape.
 *  - Window rows (today/7d/30d/all-time) map correctly.
 *  - byRoute/byModel/byApp arrays are mapped from snake_case to camelCase.
 *  - Daily series maps date strings + numeric casts.
 *  - cacheHitRate comes from AVG(cache_hit).
 *  - avgLatencyMs is null when the result row has ms:null.
 *  - sources maps from ai_source_events.
 *  - All numeric fields are coerced via Number() (handles SQLite string returns).
 *  - Empty tables produce zero/empty results cleanly.
 */
import { describe, expect, it } from 'vitest';
import { aiCostOverview } from './ai-cost-overview';

// ── Fake D1 ──────────────────────────────────────────────────────────────────

interface FakeStatement {
  bind(...args: unknown[]): FakeStatement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  _sql: string;
}

function fakeDb(opts: {
  today?: { calls: number; usd: number } | null;
  last7d?: { calls: number; usd: number } | null;
  last30d?: { calls: number; usd: number } | null;
  allTime?: { calls: number; usd: number } | null;
  byRoute?: Array<{ route_key: string; calls: number; usd: number }>;
  byModel?: Array<{ model_id: string; calls: number; usd: number }>;
  byApp?: Array<{ app_slug: string; calls: number; usd: number }>;
  daily?: Array<{ d: string; calls: number; usd: number }>;
  cacheRate?: number | null;
  latencyMs?: number | null;
  sources?: Array<{ source_kind: string; events: number; items_new: number; usd: number }>;
}) {
  const {
    today = { calls: 10, usd: 0.0012 },
    last7d = { calls: 70, usd: 0.0084 },
    last30d = { calls: 300, usd: 0.036 },
    allTime = { calls: 1000, usd: 0.12 },
    byRoute = [
      { route_key: 'cannon-news-summarise', calls: 400, usd: 0.048 },
      { route_key: 'wayfarer-city-guide-generate', calls: 50, usd: 0.05 },
    ],
    byModel = [
      { model_id: 'cf-llama-3-1-8b', calls: 800, usd: 0.096 },
      { model_id: 'cf-llama-3-3-70b-fast', calls: 50, usd: 0.05 },
    ],
    byApp = [
      { app_slug: 'cannon', calls: 400, usd: 0.048 },
      { app_slug: 'wayfarer', calls: 50, usd: 0.05 },
    ],
    daily = [
      { d: '2026-06-20', calls: 30, usd: 0.0036 },
      { d: '2026-06-21', calls: 40, usd: 0.0048 },
      { d: '2026-06-22', calls: 50, usd: 0.006 },
    ],
    cacheRate = 0.35,
    latencyMs = 420,
    sources = [
      { source_kind: 'cannon-news', events: 120, items_new: 88, usd: 0.0144 },
    ],
  } = opts;

  function makeStmt(sql: string): FakeStatement {
    const stmt: FakeStatement = {
      _sql: sql,
      bind(..._args: unknown[]) { return stmt; },

      async first<T>(): Promise<T | null> {
        // Today window
        if (sql.includes("start of day")) {
          return (today ?? null) as unknown as T;
        }
        // 7-day window (cache-hit, latency, and spend 7d share '-7 days')
        if (sql.includes("'-7 days'") || sql.includes("'-7 days'")) {
          if (sql.includes('AVG(cache_hit)')) {
            return { rate: cacheRate } as unknown as T;
          }
          if (sql.includes('AVG(latency_ms)')) {
            return { ms: latencyMs } as unknown as T;
          }
          return (last7d ?? null) as unknown as T;
        }
        // 30-day window
        if (sql.includes("'-30 days'")) {
          return (last30d ?? null) as unknown as T;
        }
        // All-time (no WHERE clause on date)
        if (sql.includes('FROM ai_usage_events') && !sql.includes('WHERE')) {
          return (allTime ?? null) as unknown as T;
        }
        return null;
      },

      async all<T>(): Promise<{ results: T[] }> {
        if (sql.includes('GROUP BY route_key')) {
          return { results: byRoute as unknown as T[] };
        }
        if (sql.includes('GROUP BY model_id')) {
          return { results: byModel as unknown as T[] };
        }
        if (sql.includes('GROUP BY app_slug')) {
          return { results: byApp as unknown as T[] };
        }
        if (sql.includes('GROUP BY d')) {
          return { results: daily as unknown as T[] };
        }
        if (sql.includes('GROUP BY source_kind')) {
          return { results: sources as unknown as T[] };
        }
        return { results: [] };
      },
    };
    return stmt;
  }

  return {
    prepare(sql: string) { return makeStmt(sql); },
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('aiCostOverview', () => {
  it('maps all four spend windows correctly', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.today.calls).toBe(10);
    expect(result.today.usd).toBeCloseTo(0.0012);

    expect(result.last7d.calls).toBe(70);
    expect(result.last7d.usd).toBeCloseTo(0.0084);

    expect(result.last30d.calls).toBe(300);
    expect(result.last30d.usd).toBeCloseTo(0.036);

    expect(result.allTime.calls).toBe(1000);
    expect(result.allTime.usd).toBeCloseTo(0.12);
  });

  it('maps byRoute from snake_case to camelCase', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.byRoute).toHaveLength(2);
    expect(result.byRoute[0]).toMatchObject({
      routeKey: 'cannon-news-summarise',
      calls: 400,
      usd: expect.closeTo(0.048),
    });
    expect(result.byRoute[1]).toMatchObject({
      routeKey: 'wayfarer-city-guide-generate',
      calls: 50,
    });
  });

  it('maps byModel from snake_case to camelCase', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.byModel).toHaveLength(2);
    expect(result.byModel[0]).toMatchObject({
      modelId: 'cf-llama-3-1-8b',
      calls: 800,
    });
  });

  it('maps byApp from snake_case to camelCase', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.byApp).toHaveLength(2);
    expect(result.byApp[0]).toMatchObject({
      appSlug: 'cannon',
      calls: 400,
    });
    expect(result.byApp[1]).toMatchObject({
      appSlug: 'wayfarer',
      calls: 50,
    });
  });

  it('maps daily series correctly', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.daily).toHaveLength(3);
    expect(result.daily[0]).toMatchObject({ day: '2026-06-20', calls: 30 });
    expect(result.daily[1]).toMatchObject({ day: '2026-06-21', calls: 40 });
    expect(result.daily[2]).toMatchObject({ day: '2026-06-22', calls: 50 });
  });

  it('maps cacheHitRate from AVG(cache_hit)', async () => {
    const db = fakeDb({ cacheRate: 0.42 });
    const result = await aiCostOverview(db as never);
    expect(result.cacheHitRate).toBeCloseTo(0.42);
  });

  it('returns null for avgLatencyMs when db returns null ms', async () => {
    const db = fakeDb({ latencyMs: null });
    const result = await aiCostOverview(db as never);
    expect(result.avgLatencyMs).toBeNull();
  });

  it('returns a number for avgLatencyMs when db returns a value', async () => {
    const db = fakeDb({ latencyMs: 420 });
    const result = await aiCostOverview(db as never);
    expect(result.avgLatencyMs).toBe(420);
  });

  it('maps sources from ai_source_events', async () => {
    const db = fakeDb({});
    const result = await aiCostOverview(db as never);

    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({
      sourceKind: 'cannon-news',
      events: 120,
      itemsNew: 88,
      usd: expect.closeTo(0.0144),
    });
  });

  it('coerces SQLite string returns via Number()', async () => {
    const db = fakeDb({
      today: { calls: '5' as unknown as number, usd: '0.0006' as unknown as number },
      allTime: { calls: '999' as unknown as number, usd: '0.11' as unknown as number },
    });
    const result = await aiCostOverview(db as never);

    expect(typeof result.today.calls).toBe('number');
    expect(result.today.calls).toBe(5);
    expect(typeof result.allTime.usd).toBe('number');
    expect(result.allTime.usd).toBeCloseTo(0.11);
  });

  it('returns zeros and empty arrays when tables are empty', async () => {
    const db = fakeDb({
      today: null,
      last7d: null,
      last30d: null,
      allTime: null,
      byRoute: [],
      byModel: [],
      byApp: [],
      daily: [],
      cacheRate: null,
      latencyMs: null,
      sources: [],
    });
    const result = await aiCostOverview(db as never);

    expect(result.today).toEqual({ calls: 0, usd: 0 });
    expect(result.last7d).toEqual({ calls: 0, usd: 0 });
    expect(result.last30d).toEqual({ calls: 0, usd: 0 });
    expect(result.allTime).toEqual({ calls: 0, usd: 0 });
    expect(result.byRoute).toEqual([]);
    expect(result.byModel).toEqual([]);
    expect(result.byApp).toEqual([]);
    expect(result.daily).toEqual([]);
    expect(result.cacheHitRate).toBe(0);
    expect(result.avgLatencyMs).toBeNull();
    expect(result.sources).toEqual([]);
  });

  it('handles null route_key and model_id gracefully', async () => {
    const db = fakeDb({
      byRoute: [{ route_key: null as unknown as string, calls: 5, usd: 0.001 }],
      byModel: [{ model_id: null as unknown as string, calls: 5, usd: 0.001 }],
      byApp: [{ app_slug: null as unknown as string, calls: 5, usd: 0.001 }],
    });
    const result = await aiCostOverview(db as never);

    expect(result.byRoute[0].routeKey).toBe('(unknown)');
    expect(result.byModel[0].modelId).toBe('(unknown)');
    expect(result.byApp[0].appSlug).toBe('(none)');
  });
});
