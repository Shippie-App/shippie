/**
 * Unit tests for vaultOverview().
 *
 * Uses a lightweight fake D1 that routes each prepare(sql) call to a canned
 * response based on SQL content — the same pattern as moderation-actions.test.ts
 * and admin/page.server.test.ts.
 *
 * Asserts:
 *  - All seven queries run and map into the typed VaultOverview shape.
 *  - pendingTransfers binds an epoch-ms integer (not a datetime string).
 *  - account_id is never selected (queries never reference that column).
 *  - Number() coercion is applied so SQLite string returns are handled.
 */
import { describe, expect, it } from 'vitest';
import { vaultOverview } from './vault-overview';

// ── Fake D1 ──────────────────────────────────────────────────────────────────
//
// prepare(sql) returns a statement whose .first()/.all() dispatch on SQL
// content to return canned rows. .bind() captures args so we can assert
// on them.

interface FakeStatement {
  bind(...args: unknown[]): FakeStatement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  _sql: string;
  _args: unknown[];
}

function fakeDb(opts: {
  identitiesCount?: number;
  signups7d?: number;
  signups30d?: number;
  objectsRow?: { n: number; bytes: number; avg: number; max: number } | null;
  byApp?: Array<{ app_slug: string; backups: number; bytes: number }>;
  activeSessions?: number;
  pendingTransfers?: number;
}) {
  const {
    identitiesCount = 42,
    signups7d = 5,
    signups30d = 18,
    objectsRow = { n: 100, bytes: 204800, avg: 2048, max: 65536 },
    byApp = [
      { app_slug: 'wayfarer', backups: 60, bytes: 122880 },
      { app_slug: 'coffee', backups: 40, bytes: 81920 },
    ],
    activeSessions = 7,
    pendingTransfers = 3,
  } = opts;

  // Track bind args so we can assert on them.
  let lastBindArgs: unknown[] = [];

  function makeStmt(sql: string): FakeStatement {
    const stmt: FakeStatement = {
      _sql: sql,
      _args: [],
      bind(...args: unknown[]) {
        stmt._args = args;
        lastBindArgs = args;
        return stmt;
      },
      async first<T>(): Promise<T | null> {
        if (sql.includes('FROM vault_identities') && !sql.includes('created_at')) {
          return { n: identitiesCount } as unknown as T;
        }
        if (sql.includes('FROM vault_identities') && sql.includes('-7 days')) {
          return { n: signups7d } as unknown as T;
        }
        if (sql.includes('FROM vault_identities') && sql.includes('-30 days')) {
          return { n: signups30d } as unknown as T;
        }
        if (sql.includes('FROM vault_objects')) {
          return objectsRow as unknown as T;
        }
        if (sql.includes('FROM vault_sessions')) {
          return { n: activeSessions } as unknown as T;
        }
        if (sql.includes('FROM vault_transfers')) {
          return { n: pendingTransfers } as unknown as T;
        }
        return null;
      },
      async all<T>(): Promise<{ results: T[] }> {
        if (sql.includes('FROM vault_objects') && sql.includes('GROUP BY app_slug')) {
          return { results: byApp as unknown as T[] };
        }
        return { results: [] };
      },
    };
    return stmt;
  }

  return {
    _lastBindArgs: () => lastBindArgs,
    prepare(sql: string) {
      return makeStmt(sql);
    },
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('vaultOverview', () => {
  it('maps identity count, signups, object stats, sessions, and transfers', async () => {
    const db = fakeDb({});
    const result = await vaultOverview(db as never);

    expect(result.users).toBe(42);
    expect(result.signups7d).toBe(5);
    expect(result.signups30d).toBe(18);
    expect(result.objects).toBe(100);
    expect(result.bytes).toBe(204800);
    expect(result.avgBytes).toBe(2048);
    expect(result.maxBytes).toBe(65536);
    expect(result.activeSessions).toBe(7);
    expect(result.pendingTransfers).toBe(3);
  });

  it('maps byApp rows to { appSlug, backups, bytes }', async () => {
    const db = fakeDb({});
    const result = await vaultOverview(db as never);

    expect(result.byApp).toHaveLength(2);
    expect(result.byApp[0]).toEqual({ appSlug: 'wayfarer', backups: 60, bytes: 122880 });
    expect(result.byApp[1]).toEqual({ appSlug: 'coffee', backups: 40, bytes: 81920 });
  });

  it('pendingTransfers binds an epoch-ms integer (not a datetime string)', async () => {
    // Capture which args were bound to the vault_transfers query.
    const boundArgs: unknown[] = [];

    const capturingDb = {
      prepare(sql: string) {
        const inner = fakeDb({}).prepare(sql);
        const originalBind = inner.bind.bind(inner);
        inner.bind = (...args: unknown[]) => {
          if (sql.includes('FROM vault_transfers')) {
            boundArgs.push(...args);
          }
          return originalBind(...args);
        };
        return inner;
      },
    };

    await vaultOverview(capturingDb as never);

    expect(boundArgs).toHaveLength(1);
    const arg = boundArgs[0];
    // Must be a number (epoch-ms), not a string like 'datetime("now")'.
    expect(typeof arg).toBe('number');
    // Must be a plausible epoch-ms (greater than year 2020).
    expect(arg as number).toBeGreaterThan(1_577_836_800_000);
  });

  it('coerces SQLite string returns via Number()', async () => {
    // SQLite can return integers as strings — ensure Number() wrapping handles it.
    const db = fakeDb({
      identitiesCount: '99' as unknown as number,
      objectsRow: { n: '50' as unknown as number, bytes: '1024' as unknown as number, avg: '20' as unknown as number, max: '512' as unknown as number },
      activeSessions: '3' as unknown as number,
      pendingTransfers: '1' as unknown as number,
    });
    const result = await vaultOverview(db as never);

    expect(result.users).toBe(99);
    expect(result.objects).toBe(50);
    expect(result.bytes).toBe(1024);
    expect(result.avgBytes).toBe(20);
    expect(result.maxBytes).toBe(512);
    expect(result.activeSessions).toBe(3);
    expect(result.pendingTransfers).toBe(1);
  });

  it('returns zeros when vault tables are empty (null rows)', async () => {
    const db = fakeDb({
      identitiesCount: 0,
      signups7d: 0,
      signups30d: 0,
      objectsRow: null,
      byApp: [],
      activeSessions: 0,
      pendingTransfers: 0,
    });
    const result = await vaultOverview(db as never);

    expect(result.users).toBe(0);
    expect(result.objects).toBe(0);
    expect(result.bytes).toBe(0);
    expect(result.byApp).toEqual([]);
    expect(result.activeSessions).toBe(0);
    expect(result.pendingTransfers).toBe(0);
  });

  it('never selects account_id — queries only reference aggregate columns', async () => {
    const seenSqls: string[] = [];
    const spyDb = {
      prepare(sql: string) {
        seenSqls.push(sql);
        return fakeDb({}).prepare(sql);
      },
    };

    await vaultOverview(spyDb as never);

    // None of the SQL strings should select the account_id column.
    for (const sql of seenSqls) {
      // GROUP BY app_slug is fine; account_id in WHERE/GROUP is also fine as
      // long as it's not in the SELECT list. Check the SELECT portion only.
      const selectPortion = sql.split(/FROM\b/i)[0] ?? '';
      expect(selectPortion.toLowerCase()).not.toContain('account_id');
    }
  });
});
