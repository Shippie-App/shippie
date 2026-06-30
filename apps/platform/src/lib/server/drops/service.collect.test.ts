import { describe, expect, it } from 'vitest';
import { createDrop } from './service';

/**
 * Fake D1 that supports createDrop's rate-limit COUNT, the drops/versions batch,
 * createCollection's INSERT, and the UPDATE drops binding the collection.
 * Captures the SQL of every `.run()` plus the args of the UPDATE drops.
 */
function fakeCollectDb() {
  const runSql: string[] = [];
  const bound: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            __sql: sql,
            __args: args,
            first: async () => {
              if (sql.includes('COUNT(*) AS c')) return { c: 0 };
              return null;
            },
            run: async () => {
              runSql.push(sql);
              bound.push({ sql, args });
              return {};
            },
          };
        },
      };
    },
    batch: async () => [],
  } as any;
  return { db, runSql, bound };
}

describe('createDrop with collect', () => {
  it('binds a feedback collection and returns the read token', async () => {
    const { db, runSql, bound } = fakeCollectDb();
    const r2 = { put: async () => null } as any;
    const kv = { put: async () => {} } as any;

    const result = await createDrop({
      db,
      r2,
      kv,
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>hi</title>') }],
      ownerUserId: 'u1',
      ipHash: 'h',
      source: 'web',
      privacy: 'shareable',
      title: 't',
      ttlHours: 24,
      publicOrigin: 'https://shippie.app',
      collect: { mode: 'feedback', publicKeyB64: 'PUBKEY', prompt: 'How was it?' },
    });

    expect(result.ok).toBe(true);
    expect(result.collect?.collectionId).toBeTruthy();
    expect(result.collect?.readToken).toMatch(/^shpc_/);
    expect(result.collect?.mode).toBe('feedback');

    // The collection INSERT ran and the drop row was updated with the binding.
    expect(runSql.some((sql) => sql.includes('INSERT INTO collections'))).toBe(true);
    const update = bound.find((b) => b.sql.includes('UPDATE drops SET collection_id'));
    expect(update).toBeTruthy();
    expect(update?.args).toContain('PUBKEY');
    expect(update?.args).toContain(result.collect?.collectionId);
  });

  it('degrades to a plain drop (ok:true, no collect) when collection binding throws', async () => {
    // A failing collection bind must NOT 500 the whole create. The drop is still
    // created; it just isn't a collecting drop. createCollection throws here
    // (its INSERT rejects), so the collect branch must be caught and skipped.
    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return {
              first: async () => (sql.includes('COUNT(*) AS c') ? { c: 0 } : null),
              run: async () => {
                if (sql.includes('INSERT INTO collections')) {
                  throw new Error('d1 down');
                }
                return {};
              },
            };
          },
        };
      },
      batch: async () => [],
    } as any;
    const r2 = { put: async () => null } as any;
    const kv = { put: async () => {} } as any;

    const result = await createDrop({
      db,
      r2,
      kv,
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>hi</title>') }],
      ownerUserId: 'u1',
      ipHash: 'h',
      source: 'web',
      privacy: 'shareable',
      title: 't',
      ttlHours: 24,
      publicOrigin: 'https://shippie.app',
      collect: { mode: 'feedback', publicKeyB64: 'PUBKEY', prompt: 'How was it?' },
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe(201);
    expect(result.collect).toBeUndefined();
    expect(result.id).toBeTruthy();
  });

  it('omits collect when not requested', async () => {
    const { db, runSql } = fakeCollectDb();
    const r2 = { put: async () => null } as any;

    const result = await createDrop({
      db,
      r2,
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>plain</title>') }],
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    expect(result.collect).toBeUndefined();
    expect(runSql.some((sql) => sql.includes('INSERT INTO collections'))).toBe(false);
  });
});
