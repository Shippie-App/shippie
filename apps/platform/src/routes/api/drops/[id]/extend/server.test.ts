import { describe, expect, it } from 'vitest';
import { POST } from './+server';

const ID = 'drp-abc123def456';

/**
 * Fake D1 modelling one Drop row owned by `ownerUserId`. The endpoint resolves
 * the request user from the session (here: no cookie → anonymous), so the happy
 * path is driven via a matching delete-token in the body and the 403 case via a
 * wrong token. Authz lives in extendDrop; this proves the route wires it.
 */
function fakeDb(opts: { ownerUserId?: string | null; deleteTokenHash?: string | null } = {}) {
  const row = {
    id: ID,
    owner_user_id: opts.ownerUserId ?? null,
    delete_token_hash: opts.deleteTokenHash ?? null,
    state: 'live',
    expires_at: '2020-01-01T00:00:00.000Z',
    updated_at: '2020-01-01T00:00:00.000Z',
  };
  return {
    row,
    prepare(sql: string) {
      const statement = {
        _args: [] as unknown[],
        bind(...args: unknown[]) {
          statement._args = args;
          return statement;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('SELECT id, owner_user_id')) {
            return {
              id: row.id,
              owner_user_id: row.owner_user_id,
              delete_token_hash: row.delete_token_hash,
              state: row.state,
            } as T;
          }
          return null;
        },
        async run() {
          if (sql.includes('SET expires_at')) {
            row.expires_at = String(statement._args[0]);
            row.updated_at = String(statement._args[1]);
          }
          return { success: true };
        },
      };
      return statement;
    },
  };
}

async function sha256HexTest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function eventFor(id: string, body: unknown, db: ReturnType<typeof fakeDb>) {
  return {
    params: { id },
    request: new Request(`https://shippie.app/api/drops/${id}/extend`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    platform: { env: { DB: db, CACHE: { get: async () => null, put: async () => {}, delete: async () => {} } } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/drops/[id]/extend', () => {
  it('extends with a matching delete-token and returns the new expires_at', async () => {
    const token = 'shpd_anon_tok';
    const db = fakeDb({ ownerUserId: null, deleteTokenHash: await sha256HexTest(token) });
    const res = await POST(eventFor(ID, { ttl_hours: 24, delete_token: token }, db));
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { success: boolean; expires_at: string };
    expect(payload.success).toBe(true);
    expect(payload.expires_at).toBe(db.row.expires_at);
    expect(Date.parse(db.row.expires_at)).toBeGreaterThan(Date.parse('2020-01-01T00:00:00.000Z'));
  });

  it('forbids a wrong delete-token with 403', async () => {
    const db = fakeDb({ ownerUserId: null, deleteTokenHash: await sha256HexTest('right') });
    const res = await POST(eventFor(ID, { ttl_hours: 24, delete_token: 'wrong' }, db));
    expect(res.status).toBe(403);
    expect(db.row.expires_at).toBe('2020-01-01T00:00:00.000Z');
  });

  it('rejects a missing/invalid ttl with 400', async () => {
    const db = fakeDb({ ownerUserId: null, deleteTokenHash: await sha256HexTest('right') });
    const res = await POST(eventFor(ID, { delete_token: 'right' }, db));
    expect(res.status).toBe(400);
  });
});
