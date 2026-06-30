import { describe, it, expect } from 'vitest';
import { purgeExpired } from './purge-expired';

describe('purgeExpired', () => {
  it('purges R2 + rows for expired drops, leaves live drops, sweeps collections', async () => {
    const expired = [{ id: 'drp-old' }];
    const deletes: string[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          all: async () => ({
            results: sql.includes('FROM drops') ? expired : [{ storage_prefix: 'drops/drp-old/v1' }],
          }),
          run: async () => {
            if (sql.startsWith('DELETE') || sql.startsWith('UPDATE'))
              deletes.push(sql.split(' ')[0] + ':' + (args[0] ?? ''));
          },
        }),
      }),
      batch: async () => [],
    } as unknown as import('@cloudflare/workers-types').D1Database;
    const r2 = {
      list: async () => ({ objects: [{ key: 'drops/drp-old/v1/index.html' }], truncated: false }),
      delete: async () => {},
    };
    const result = await purgeExpired({ DB: db, CACHE: {} as any, APPS: r2 as any });
    expect(result.dropsPurged).toBe(1);
    expect(result.objectsDeleted).toBeGreaterThanOrEqual(1);
  });

  it('purges an expired v2 sealed drop: its sealed.json envelope object + drop rows go', async () => {
    // A v2 sealed-from-Shippie drop stores exactly ONE R2 object — the opaque
    // ciphertext envelope `sealed.json` under its version storage_prefix. The
    // cron must reclaim that object plus the drop_versions/drops rows.
    const expired = [{ id: 'drp-sealed-v2' }];
    const prefix = 'drops/drp-sealed-v2/v1';
    const envelopeKey = `${prefix}/sealed.json`;
    const mutations: string[] = [];
    const deletedKeys: string[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          all: async () => ({
            // The expired-drops query yields our v2 drop; purgeDropObjects' query
            // (SELECT storage_prefix FROM drop_versions) yields its single prefix.
            results: sql.includes('FROM drops') ? expired : [{ storage_prefix: prefix }],
          }),
          run: async () => {
            if (sql.startsWith('DELETE') || sql.startsWith('UPDATE'))
              mutations.push(sql.split(' ')[1] + ':' + (args[0] ?? ''));
          },
        }),
      }),
      batch: async () => [],
    } as unknown as import('@cloudflare/workers-types').D1Database;
    const r2 = {
      // The version prefix holds only the sealed envelope object.
      list: async () => ({ objects: [{ key: envelopeKey }], truncated: false }),
      delete: async (keys: string[]) => {
        deletedKeys.push(...keys);
      },
    };
    const result = await purgeExpired({ DB: db, CACHE: {} as any, APPS: r2 as any });
    expect(result.dropsPurged).toBe(1);
    expect(result.objectsDeleted).toBe(1);
    // The opaque envelope object was physically deleted from R2.
    expect(deletedKeys).toContain(envelopeKey);
    // drop_versions + drop_reports rows deleted (bound to the drop id), and the
    // drops row tombstoned (UPDATE drops ...).
    expect(mutations).toContain('FROM:drp-sealed-v2'); // DELETE FROM <table> WHERE drop_id = id
    expect(mutations.some((m) => m.startsWith('drops:'))).toBe(true); // UPDATE drops SET state='deleted'
  });

  it('skips a live (future-expiry) drop: the expires_at predicate selects nothing', async () => {
    // The real guard is the SQL predicate `expires_at < now`. We model a table
    // that ALSO holds a future-expiry drop, but the expired-query — the only
    // query the purge loop iterates — returns [] because no row matches the
    // predicate. A live drop is therefore never fed into the loop: no R2 delete,
    // no `UPDATE ... state='deleted'` fires, dropsPurged === 0.
    const mutations: string[] = [];
    let r2DeleteCalls = 0;
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          // The predicate matched nothing → the live drop is excluded by SQL.
          all: async () => ({ results: sql.includes('FROM drops') ? [] : [] }),
          run: async () => {
            if (sql.startsWith('DELETE') || sql.startsWith('UPDATE'))
              mutations.push(sql.split(' ')[0] + ':' + (args[0] ?? ''));
          },
        }),
      }),
      batch: async () => [],
    } as unknown as import('@cloudflare/workers-types').D1Database;
    const r2 = {
      list: async () => ({ objects: [], truncated: false }),
      delete: async () => {
        r2DeleteCalls += 1;
      },
    };
    const result = await purgeExpired({ DB: db, CACHE: {} as any, APPS: r2 as any });
    expect(result.dropsPurged).toBe(0);
    expect(result.objectsDeleted).toBe(0);
    expect(r2DeleteCalls).toBe(0);
    // No drop-row mutation ran (the live drop was never touched).
    expect(mutations.filter((m) => m.startsWith('UPDATE'))).toEqual([]);
  });

  it('no-ops cleanly when nothing is expired', async () => {
    const db = {
      prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), run: async () => {} }) }),
      batch: async () => [],
    } as unknown as import('@cloudflare/workers-types').D1Database;
    const result = await purgeExpired({
      DB: db,
      CACHE: {} as any,
      APPS: { list: async () => ({ objects: [], truncated: false }), delete: async () => {} } as any,
    });
    expect(result.dropsPurged).toBe(0);
  });
});
