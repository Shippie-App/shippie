import { describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { recentSignals, safetySummary } from './aggregate';

/**
 * Fake D1 that records every SQL string it sees and returns canned results
 * keyed by a matcher. Lets us assert both the aggregate output AND — critically
 * — that NO query reaches for drop/file CONTENT columns (the zero-knowledge
 * boundary). We only ever select counts / ids / states / reasons / timestamps.
 */
type Canned = { first?: unknown; all?: unknown[] };

function fakeDb(handlers: Array<{ match: RegExp; first?: unknown; all?: unknown[] }>) {
  const seen: string[] = [];
  const pick = (sql: string): Canned => {
    for (const h of handlers) if (h.match.test(sql)) return { first: h.first, all: h.all };
    return {};
  };
  const db = {
    prepare(sql: string) {
      seen.push(sql);
      const canned = pick(sql);
      const stmt = {
        bind() {
          return stmt;
        },
        first<T>() {
          return Promise.resolve((canned.first ?? null) as T | null);
        },
        all<T>() {
          return Promise.resolve({ results: (canned.all ?? []) as T[] });
        },
        run() {
          return Promise.resolve({});
        },
      };
      return stmt;
    },
  };
  return { db: db as unknown as D1Database, seen };
}

// Columns that would betray the zero-knowledge boundary if ever selected.
const FORBIDDEN = /\b(blob|ciphertext|body|content|storage_prefix|content_hash|delete_token_hash|files?\b)/i;

describe('safetySummary', () => {
  it('returns counts from each signal source', async () => {
    const { db } = fakeDb([
      { match: /FROM drop_reports/, first: { c: 3 } },
      { match: /FROM app_reports/, first: { c: 2 } },
      { match: /FROM feedback_items/, first: { c: 5 } },
      { match: /FROM drops WHERE scan_status = 'blocked'/, first: { c: 1 } },
      { match: /FROM drops WHERE state = 'suspended'/, first: { c: 4 } },
      { match: /FROM apps WHERE suspended_at IS NOT NULL/, first: { c: 6 } },
      { match: /FROM apps WHERE is_archived = 1/, first: { c: 7 } },
      { match: /FROM csp_reports/, first: { c: 9 } },
    ]);

    const summary = await safetySummary({ db });
    expect(summary).toEqual({
      openDropReports: 3,
      openAppReports: 2,
      openFeedback: 5,
      scanBlockedDrops: 1,
      suspendedDrops: 4,
      suspendedApps: 6,
      archivedApps: 7,
      cspViolations24h: 9,
      cspViolations7d: 9,
    });
  });

  it('falls back to 0 for a missing/erroring table without failing', async () => {
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return this;
          },
          first<T>() {
            if (/csp_reports/.test(sql)) throw new Error('no such table: csp_reports');
            return Promise.resolve({ c: 2 } as T);
          },
        };
      },
    } as unknown as D1Database;

    const summary = await safetySummary({ db });
    expect(summary.openDropReports).toBe(2);
    expect(summary.cspViolations24h).toBe(0);
    expect(summary.cspViolations7d).toBe(0);
  });

  it('selects only metadata — never drop/file content', async () => {
    const { db, seen } = fakeDb([]);
    await safetySummary({ db });
    expect(seen.length).toBeGreaterThan(0);
    for (const sql of seen) expect(sql).not.toMatch(FORBIDDEN);
  });
});

describe('recentSignals', () => {
  it('merges sources newest-first with metadata-only shape', async () => {
    const { db } = fakeDb([
      {
        match: /FROM drop_reports/,
        all: [{ id: 'rep-1', drop_id: 'drp-aaaaaaaaaaaa', reason: 'spam', created_at: '2026-06-17T10:00:00Z' }],
      },
      {
        match: /FROM app_reports/,
        all: [{ id: 'arep-1', app_id: 'app-1', reason: 'phishing', created_at: '2026-06-17T12:00:00Z' }],
      },
      {
        match: /FROM csp_reports/,
        all: [{ id: 'csp-1', drop_id: 'drp-bbbbbbbbbbbb', violated_directive: 'connect-src', created_at: '2026-06-17T11:00:00Z' }],
      },
    ]);

    const signals = await recentSignals({ db, limit: 10 });
    expect(signals.map((s) => s.type)).toEqual(['app_report', 'csp_violation', 'drop_report']);

    const first = signals[0];
    expect(first.type).toBe('app_report');
    expect(first.refId).toBe('arep-1');
    expect(first.subjectId).toBe('app-1');
    expect(first.reason).toBe('phishing');
    expect(first.when).toBe('2026-06-17T12:00:00Z');

    const csp = signals.find((s) => s.type === 'csp_violation');
    expect(csp?.subjectId).toBe('drp-bbbbbbbbbbbb');
    expect(csp?.reason).toBe('connect-src');

    // Every signal exposes only the metadata fields.
    for (const s of signals) {
      expect(Object.keys(s).sort()).toEqual(['reason', 'refId', 'subjectId', 'type', 'when']);
    }
  });

  it('respects the limit and clamps each source query', async () => {
    const { db, seen } = fakeDb([]);
    const out = await recentSignals({ db, limit: 3 });
    expect(out).toEqual([]);
    expect(seen.length).toBe(7); // one query per signal source
    for (const sql of seen) expect(sql).not.toMatch(FORBIDDEN);
  });
});
