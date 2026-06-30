import { describe, expect, test } from 'vitest';
import { appAnalytics, dropOverview, emptyAppAnalytics } from './drilldown';

/**
 * Fake D1 that records every prepared SQL string and its bound params, and
 * dispatches canned result rows by matching on the SQL text. Lets us assert
 * both the returned shape AND the privacy properties of the queries.
 */
function fakeDb(opts: {
  first?: (sql: string, params: unknown[]) => unknown;
  all?: (sql: string, params: unknown[]) => unknown[];
  record: { sql: string; params: unknown[] }[];
}) {
  return {
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...params: unknown[]) {
          opts.record.push({ sql: normalized, params });
          return {
            first: async () => (opts.first ? opts.first(normalized, params) : null),
            all: async () => ({ results: opts.all ? opts.all(normalized, params) : [] }),
          };
        },
      };
    },
  } as unknown as D1Database;
}

describe('appAnalytics', () => {
  test('returns scoped, aggregate metrics for one app', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({
      record,
      first: () => ({ totalEvents: 42, opens: 10, installs: 3, anonSessions: 7, lastSeen: '2026-06-16 09:00:00' }),
      all: (sql) => {
        if (sql.includes('date(created_at) AS day')) {
          return [
            { day: '2026-06-15', events: 20, opens: 5, installs: 1 },
            { day: '2026-06-16', events: 22, opens: 5, installs: 2 },
          ];
        }
        if (sql.includes('event_name AS eventName')) {
          return [
            { eventName: 'app_open', count: 10 },
            { eventName: 'viewport_mode', count: 8 },
          ];
        }
        return [];
      },
    });

    const result = await appAnalytics({ db, appId: 'app_123' });

    expect(result).toEqual({
      totalEvents: 42,
      opens: 10,
      installs: 3,
      anonSessions: 7,
      dailyShape: [
        { day: '2026-06-15', events: 20, opens: 5, installs: 1 },
        { day: '2026-06-16', events: 22, opens: 5, installs: 2 },
      ],
      eventMix: [
        { eventName: 'app_open', count: 10 },
        { eventName: 'viewport_mode', count: 8 },
      ],
      lastSeen: '2026-06-16 09:00:00',
    });
  });

  test('every app query is scoped to the given app_id only', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record, first: () => null, all: () => [] });

    await appAnalytics({ db, appId: 'app_scoped' });

    expect(record.length).toBeGreaterThanOrEqual(3);
    for (const { sql, params } of record) {
      // Scoped to exactly one app_id, the first bound param.
      expect(sql).toContain('WHERE app_id = ?');
      expect(params[0]).toBe('app_scoped');
    }
  });

  test('no app query selects raw event payload content', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record, first: () => null, all: () => [] });

    await appAnalytics({ db, appId: 'app_x' });

    for (const { sql } of record) {
      // Aggregate counts / coarse names only — never the sanitized payload blob.
      expect(sql).not.toMatch(/SELECT[^;]*\bproperties\b/i);
      expect(sql).not.toMatch(/json_extract\(\s*properties/i);
      expect(sql.toLowerCase()).not.toContain(' url');
      expect(sql.toLowerCase()).not.toContain('referrer');
    }
  });

  test('returns empty analytics when db is missing or appId is empty', async () => {
    expect(await appAnalytics({ db: null, appId: 'app_1' })).toEqual(emptyAppAnalytics());
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record });
    expect(await appAnalytics({ db, appId: '' })).toEqual(emptyAppAnalytics());
    expect(record.length).toBe(0);
  });
});

describe('dropOverview', () => {
  test('returns metadata-only overview for one drop', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({
      record,
      first: () => ({
        state: 'live',
        privacy: 'shareable',
        createdAt: '2026-06-10 12:00:00',
        expiresAt: '2026-07-10 12:00:00',
        files: 4,
        totalBytes: 102400,
        scanStatus: 'clean',
        versions: 2,
        openReports: 1,
      }),
    });

    const result = await dropOverview({ db, dropId: 'drp_abc' });

    expect(result).toEqual({
      state: 'live',
      privacy: 'shareable',
      createdAt: '2026-06-10 12:00:00',
      expiresAt: '2026-07-10 12:00:00',
      versions: 2,
      files: 4,
      totalBytes: 102400,
      scanStatus: 'clean',
      openReports: 1,
    });
    expect(record[0].params).toEqual(['drp_abc']);
  });

  test('counts only OPEN reports via drop_reports join', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record, first: () => null });
    await dropOverview({ db, dropId: 'drp_x' });
    expect(record[0].sql).toContain('drop_reports');
    expect(record[0].sql).toContain("status = 'open'");
  });

  test('drop query selects no content / blob / storage bytes', async () => {
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record, first: () => null });
    await dropOverview({ db, dropId: 'drp_x' });
    const sql = record[0].sql.toLowerCase();
    // Metadata columns + counts only — never blobs, storage prefixes, content hashes, tokens.
    expect(sql).not.toContain('blob');
    expect(sql).not.toContain('storage_prefix');
    expect(sql).not.toContain('content_hash');
    expect(sql).not.toContain('delete_token_hash');
    expect(sql).not.toContain('ip_hash');
    // No fabricated view metric.
    expect(sql).not.toContain('view_count');
  });

  test('returns null when db is missing or dropId is empty', async () => {
    expect(await dropOverview({ db: null, dropId: 'drp_1' })).toBeNull();
    const record: { sql: string; params: unknown[] }[] = [];
    const db = fakeDb({ record });
    expect(await dropOverview({ db, dropId: '' })).toBeNull();
    expect(record.length).toBe(0);
  });
});
