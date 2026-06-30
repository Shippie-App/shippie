import { describe, expect, it } from 'vitest';
import { deleteDrop, loadDropState, serveDrop, suspendDrop, unsuspendDrop } from './service';

const ID = 'drp-abc123def456';

/** Mirror service.ts's sha256Hex so a test can mint a matching delete-token hash. */
async function sha256HexTest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Mutable fake D1 + KV that models a single Drop row so we can prove the kill
 * switch end to end: D1 state changes AND the KV cache is purged (not left
 * serving a stale `live`).
 */
function fakeStore(initialState = 'live') {
  const row = {
    id: ID,
    privacy: 'shareable' as const,
    state: initialState,
    active_version_id: `${ID}_v1`,
    entry_path: 'index.html',
    expires_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null as string | null,
    suspension_reason: null as string | null,
    storage_prefix: `drops/${ID}/v1`,
  };
  const kv = new Map<string, string>();
  const kvOps: string[] = [];

  const db = {
    prepare(sql: string) {
      return {
        bind(..._args: unknown[]) {
          return {
            first: async () => {
              if (sql.includes('SELECT id, state FROM drops')) return { id: row.id, state: row.state };
              if (sql.includes('FROM drops d')) return { ...row };
              if (sql.includes('SELECT id, owner_user_id')) {
                return { id: row.id, owner_user_id: 'user_1', delete_token_hash: null, state: row.state };
              }
              return null;
            },
            run: async () => {
              // Key on the SET clause only — the unsuspend UPDATE also mentions
              // state = 'suspended' in its WHERE guard.
              if (sql.includes("SET state = 'suspended'")) {
                row.state = 'suspended';
                row.suspension_reason = 'policy';
              } else if (sql.includes("SET state = 'deleted'")) {
                row.state = 'deleted';
              } else if (sql.includes("SET state = 'live'")) {
                row.state = 'live';
                row.suspension_reason = null;
              }
              return {};
            },
          };
        },
      };
    },
  } as any;

  const kvBinding = {
    get: async (key: string) => kv.get(key) ?? null,
    put: async (key: string, value: string) => {
      kvOps.push(`put:${key}`);
      kv.set(key, value);
    },
    delete: async (key: string) => {
      kvOps.push(`delete:${key}`);
      kv.delete(key);
    },
  } as any;

  const r2 = {
    get: async () => ({
      body: new Response('<!doctype html><title>x</title>').body,
      httpMetadata: { contentType: 'text/html; charset=utf-8' },
    }),
  } as any;

  return { db, kv: kvBinding, r2, kvStore: kv, kvOps, row };
}

describe('Drop kill switch', () => {
  it('suspends in D1 and purges the KV cache so serving 451s on the next request', async () => {
    const store = fakeStore('live');
    // Prime the cache with a stale `live` state (the dangerous case).
    store.kvStore.set(`drops:${ID}:state`, JSON.stringify({ state: 'live', id: ID }));

    const res = await suspendDrop({ db: store.db, kv: store.kv, id: ID, reason: 'phishing' });
    expect(res.ok).toBe(true);
    expect(store.row.state).toBe('suspended');
    // KV key must be DELETED, not rewritten with a TTL.
    expect(store.kvOps).toContain(`delete:drops:${ID}:state`);
    expect(store.kvStore.has(`drops:${ID}:state`)).toBe(false);

    const served = await serveDrop({
      db: store.db,
      r2: store.r2,
      kv: store.kv,
      id: ID,
      request: new Request(`https://${ID}.drops.shippie.app/`),
    });
    expect(served.status).toBe(451);
  });

  it('delete purges the KV cache (kv.delete, not kv.put)', async () => {
    const store = fakeStore('live');
    store.kvStore.set(`drops:${ID}:state`, JSON.stringify({ state: 'live', id: ID }));

    const res = await deleteDrop({ db: store.db, kv: store.kv, id: ID, ownerUserId: 'user_1' });
    expect(res.ok).toBe(true);
    expect(store.kvOps).toContain(`delete:drops:${ID}:state`);
    expect(store.kvOps.some((op) => op.startsWith('put:'))).toBe(false);
    expect(store.kvStore.has(`drops:${ID}:state`)).toBe(false);
  });

  it('delete with an r2 binding frees the underlying R2 objects', async () => {
    const r2Deletes: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return {
              first: async () =>
                sql.includes('SELECT id, owner_user_id')
                  ? { id: ID, owner_user_id: 'user_1', delete_token_hash: null, state: 'live' }
                  : null,
              run: async () => ({}),
              all: async () =>
                sql.includes('FROM drop_versions')
                  ? { results: [{ storage_prefix: `drops/${ID}/v1` }] }
                  : { results: [] },
            };
          },
        };
      },
    } as any;
    const kv = { get: async () => null, put: async () => {}, delete: async () => {} } as any;
    const r2 = {
      list: async ({ prefix }: { prefix: string }) => ({
        objects: [{ key: `${prefix}/index.html` }],
        truncated: false,
        cursor: undefined,
      }),
      delete: async (k: string | string[]) => {
        for (const key of Array.isArray(k) ? k : [k]) r2Deletes.push(key);
      },
    } as any;

    const res = await deleteDrop({ db, kv, r2, id: ID, ownerUserId: 'user_1' });
    expect(res.ok).toBe(true);
    expect(r2Deletes).toContain(`drops/${ID}/v1/index.html`);
  });

  it('delete cascades closeCollection for a collecting drop', async () => {
    const COL = 'col-abc123def456';
    const closeSql: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return {
              first: async () => {
                if (sql.includes('SELECT id, owner_user_id, delete_token_hash, state, collection_id FROM drops')) {
                  return { id: ID, owner_user_id: 'user_1', delete_token_hash: null, state: 'live', collection_id: COL };
                }
                if (sql.includes('FROM collections WHERE id')) {
                  return {
                    id: COL,
                    owner_user_id: 'user_1',
                    kind: 'feedback',
                    read_token_hash: 'h',
                    opens_at: null,
                    closes_at: null,
                    expires_at: '2099-01-01T00:00:00.000Z',
                    max_per_submitter: 1,
                    max_total: 500,
                    state: 'open',
                  };
                }
                return null;
              },
              run: async () => {
                closeSql.push(sql);
                return {};
              },
              all: async () => ({ results: [] }),
            };
          },
        };
      },
    } as any;
    const kv = { get: async () => null, put: async () => {}, delete: async () => {} } as any;

    const res = await deleteDrop({ db, kv, id: ID, ownerUserId: 'user_1' });
    expect(res.ok).toBe(true);
    expect(closeSql.some((sql) => sql.includes("UPDATE collections SET state = 'closed'"))).toBe(true);
  });

  it('anonymous delete cascade closes the bound collection via the unchecked path', async () => {
    // An anonymous collecting drop: owner_user_id is null, deleted via its
    // delete-token. The old cascade called closeCollection({ ownerUserId: null })
    // which 401s, so the bound collection stayed OPEN after its drop was gone.
    // closeCollectionUnchecked must close it regardless of collection ownership.
    const COL = 'col-abc123def456';
    const DELETE_TOKEN = 'shpd_anon_tok';
    const tokenHash = await sha256HexTest(DELETE_TOKEN);
    const closeSql: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return {
              first: async () => {
                if (sql.includes('SELECT id, owner_user_id, delete_token_hash, state, collection_id FROM drops')) {
                  return { id: ID, owner_user_id: null, delete_token_hash: tokenHash, state: 'live', collection_id: COL };
                }
                return null;
              },
              run: async () => {
                closeSql.push(sql);
                return {};
              },
              all: async () => ({ results: [] }),
            };
          },
        };
      },
    } as any;
    const kv = { get: async () => null, put: async () => {}, delete: async () => {} } as any;

    const res = await deleteDrop({ db, kv, id: ID, ownerUserId: null, deleteToken: DELETE_TOKEN });
    expect(res.ok).toBe(true);
    // The collection was closed even though no collection owner could authorize it.
    expect(closeSql.some((sql) => sql.includes("UPDATE collections SET state = 'closed'"))).toBe(true);
    // And the unchecked path never SELECTs the collection row for an authz re-check.
    expect(closeSql.some((sql) => sql.includes('FROM collections WHERE id'))).toBe(false);
  });

  it('unsuspend restores live and purges the cache', async () => {
    const store = fakeStore('suspended');
    const res = await unsuspendDrop({ db: store.db, kv: store.kv, id: ID });
    expect(res.ok).toBe(true);
    expect(store.row.state).toBe('live');
    expect(store.kvOps).toContain(`delete:drops:${ID}:state`);

    const state = await loadDropState({ db: store.db, kv: store.kv, id: ID });
    expect(state.state).toBe('live');
  });

  it('rejects suspending an invalid id (404) or a deleted Drop (410)', async () => {
    const store = fakeStore('live');
    const bad = await suspendDrop({ db: store.db, kv: store.kv, id: 'not-a-drop-id' });
    expect(bad.ok).toBe(false);
    expect(bad.status).toBe(404);

    const deletedStore = fakeStore('deleted');
    const res = await suspendDrop({ db: deletedStore.db, kv: deletedStore.kv, id: ID });
    expect(res.ok).toBe(false);
    expect(res.status).toBe(410);
  });
});
