/**
 * DELETE /api/collections/[id] — collector closes the whole collection (board).
 *
 * Reuses the shipped `closeCollection` (read-token OR owner session). Closing
 * keeps ciphertext readable by the collector but rejects new writes. Maps the
 * service statuses straight through (200 closed, 401 no auth, 403 forbidden).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DELETE } from './+server';

const COL_ID = 'col-abc123def456';
const READ_TOKEN = 'shpc_token';
let readTokenHash = '';

beforeAll(async () => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(READ_TOKEN));
  readTokenHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
});

/** A fake D1 modelling one open collection whose read-token hash matches READ_TOKEN. */
function fakeDb() {
  const updates: string[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              if (sql.includes('FROM collections WHERE id')) {
                return {
                  id: COL_ID,
                  owner_user_id: null,
                  kind: 'board',
                  read_token_hash: readTokenHash,
                  opens_at: null,
                  closes_at: null,
                  expires_at: '2099-01-01T00:00:00.000Z',
                  max_per_submitter: null,
                  max_total: null,
                  state: 'open',
                };
              }
              return null;
            },
            run: async () => {
              if (sql.startsWith('UPDATE collections')) updates.push(String(args[0] ?? ''));
              return {};
            },
          };
        },
      };
    },
  } as any;
  return { db, updates };
}

function makeEvent(db: unknown, headers: Record<string, string> = {}, user: { id: string } | null = null) {
  return {
    params: { id: COL_ID },
    platform: { env: { DB: db } },
    locals: { user },
    request: new Request(`https://shippie.app/api/collections/${COL_ID}`, { method: 'DELETE', headers }),
  } as unknown as Parameters<typeof DELETE>[0];
}

describe('DELETE /api/collections/[id]', () => {
  it('closes the collection with a valid read token (200)', async () => {
    const { db, updates } = fakeDb();
    const res = await DELETE(makeEvent(db, { 'x-collection-read-token': READ_TOKEN }));
    expect(res.status).toBe(200);
    expect(updates.length).toBe(1);
  });

  it('401s when neither a read token nor an owner session is present', async () => {
    const { db } = fakeDb();
    const res = await DELETE(makeEvent(db));
    expect(res.status).toBe(401);
  });

  it('403s a wrong read token', async () => {
    const { db } = fakeDb();
    const res = await DELETE(makeEvent(db, { 'x-collection-read-token': 'shpc_wrong' }));
    expect(res.status).toBe(403);
  });
});
