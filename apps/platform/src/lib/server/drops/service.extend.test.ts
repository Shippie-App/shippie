import { describe, expect, it } from 'vitest';
import { extendDrop } from './service';

const ID = 'drp-abc123def456';

/** Mirror service.ts's sha256Hex so a test can mint a matching delete-token hash. */
async function sha256HexTest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Mutable fake D1 + KV modelling a single Drop row so we can prove extendDrop
 * bumps expires_at/updated_at in D1 AND purges the KV state cache. Authz mirrors
 * deleteDrop: owner session OR a matching delete-token.
 */
function fakeStore(opts: { ownerUserId?: string | null; deleteTokenHash?: string | null } = {}) {
  const row = {
    id: ID,
    owner_user_id: opts.ownerUserId ?? 'user_1',
    delete_token_hash: opts.deleteTokenHash ?? null,
    state: 'live',
    expires_at: '2020-01-01T00:00:00.000Z',
    updated_at: '2020-01-01T00:00:00.000Z',
  };
  const kv = new Map<string, string>();
  const kvOps: string[] = [];

  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              if (sql.includes('SELECT id, owner_user_id')) {
                return {
                  id: row.id,
                  owner_user_id: row.owner_user_id,
                  delete_token_hash: row.delete_token_hash,
                  state: row.state,
                };
              }
              return null;
            },
            run: async () => {
              if (sql.includes("SET expires_at")) {
                row.expires_at = String(args[0]);
                row.updated_at = String(args[1]);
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

  return { db, kv: kvBinding, kvStore: kv, kvOps, row };
}

describe('extendDrop', () => {
  it('owner can extend; bumps expires_at + updated_at and purges the KV cache', async () => {
    const store = fakeStore({ ownerUserId: 'user_1' });
    store.kvStore.set(`drops:${ID}:state`, JSON.stringify({ state: 'live', id: ID }));
    const before = store.row.expires_at;

    const res = await extendDrop({ db: store.db, kv: store.kv, id: ID, ownerUserId: 'user_1', ttlHours: 168 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.status).toBe(200);
    // expires_at moved forward from the stale past value to roughly now + 168h.
    expect(Date.parse(store.row.expires_at)).toBeGreaterThan(Date.parse(before));
    expect(res.expiresAt).toBe(store.row.expires_at);
    expect(store.row.updated_at).not.toBe('2020-01-01T00:00:00.000Z');
    // KV cache purged (delete, not put) so the next serve reads the new expiry.
    expect(store.kvOps).toContain(`delete:drops:${ID}:state`);
    expect(store.kvOps.some((op) => op.startsWith('put:'))).toBe(false);
    expect(store.kvStore.has(`drops:${ID}:state`)).toBe(false);
  });

  it('a matching delete-token can extend an anonymous Drop', async () => {
    const DELETE_TOKEN = 'shpd_anon_tok';
    const store = fakeStore({ ownerUserId: null, deleteTokenHash: await sha256HexTest(DELETE_TOKEN) });
    const res = await extendDrop({
      db: store.db,
      kv: store.kv,
      id: ID,
      ownerUserId: null,
      deleteToken: DELETE_TOKEN,
      ttlHours: 24,
    });
    expect(res.ok).toBe(true);
  });

  it('a wrong delete-token is forbidden (403)', async () => {
    const store = fakeStore({ ownerUserId: null, deleteTokenHash: await sha256HexTest('right-token') });
    const res = await extendDrop({
      db: store.db,
      kv: store.kv,
      id: ID,
      ownerUserId: null,
      deleteToken: 'wrong-token',
      ttlHours: 24,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(403);
  });

  it('no owner and no token is forbidden (403)', async () => {
    const store = fakeStore({ ownerUserId: 'user_1' });
    const res = await extendDrop({ db: store.db, kv: store.kv, id: ID, ttlHours: 24 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(403);
  });

  it('a non-owner session is forbidden (403)', async () => {
    const store = fakeStore({ ownerUserId: 'user_1' });
    const res = await extendDrop({ db: store.db, kv: store.kv, id: ID, ownerUserId: 'someone_else', ttlHours: 24 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(403);
  });

  it('a missing Drop is 404', async () => {
    const store = fakeStore();
    const res = await extendDrop({ db: store.db, kv: store.kv, id: 'not-a-drop-id', ownerUserId: 'user_1', ttlHours: 24 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(404);
  });

  it('refuses to extend a deleted Drop (410) and does not mutate expires_at', async () => {
    const store = fakeStore({ ownerUserId: 'user_1' });
    store.row.state = 'deleted';
    const before = store.row.expires_at;
    const beforeUpdated = store.row.updated_at;
    const res = await extendDrop({ db: store.db, kv: store.kv, id: ID, ownerUserId: 'user_1', ttlHours: 168 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(410);
    // The purged content must NOT be revived: expires_at/updated_at unchanged.
    expect(store.row.expires_at).toBe(before);
    expect(store.row.updated_at).toBe(beforeUpdated);
  });

  it('refuses to extend a suspended Drop (409) and does not mutate expires_at', async () => {
    const store = fakeStore({ ownerUserId: 'user_1' });
    store.row.state = 'suspended';
    const before = store.row.expires_at;
    const beforeUpdated = store.row.updated_at;
    const res = await extendDrop({ db: store.db, kv: store.kv, id: ID, ownerUserId: 'user_1', ttlHours: 168 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(store.row.expires_at).toBe(before);
    expect(store.row.updated_at).toBe(beforeUpdated);
  });

  it('clamps an anonymous (token-authed) extend to MAX_ANON_TTL_HOURS (24h)', async () => {
    const DELETE_TOKEN = 'shpd_anon_tok';
    const store = fakeStore({ ownerUserId: null, deleteTokenHash: await sha256HexTest(DELETE_TOKEN) });
    const res = await extendDrop({
      db: store.db,
      kv: store.kv,
      id: ID,
      ownerUserId: null,
      deleteToken: DELETE_TOKEN,
      ttlHours: 720, // asks for 30d but anon is capped at 24h
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const ms = Date.parse(store.row.expires_at) - Date.now();
    const hours = ms / 3_600_000;
    // Clamped to 24h (allow a little slack for execution time).
    expect(hours).toBeLessThanOrEqual(24.1);
    expect(hours).toBeGreaterThan(23);
  });
});
