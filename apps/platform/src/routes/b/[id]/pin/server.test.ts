/**
 * /b/[id]/pin POST — sealed board pin.
 *
 * Asserts the endpoint resolves the bound BOARD collection from the DROP id (so
 * a contributor can't target an arbitrary collection), stores the opaque blob,
 * and maps submitToCollection's statuses straight through (201 stored, 410
 * closed/expired).
 */
import { describe, expect, it } from 'vitest';
import { POST } from './+server';

const DROP_ID = 'drp-abc123def456';
const COL_ID = 'col-abc123def456';

/** A fake D1 modelling one board drop + its open/closed collection. */
function fakeDb(
  opts: {
    dropState?: string;
    collectionState?: string;
    collectionId?: string | null;
    kind?: string;
    maxTotal?: number | null;
    submissionCount?: number;
  } = {},
) {
  const dropState = opts.dropState ?? 'live';
  const collectionState = opts.collectionState ?? 'open';
  const collectionId = opts.collectionId === undefined ? COL_ID : opts.collectionId;
  const kind = opts.kind ?? 'board';
  const maxTotal = opts.maxTotal ?? null;
  const submissionCount = opts.submissionCount ?? 0;
  const inserted: unknown[][] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              // The pin endpoint resolves the board collection FROM the drop id,
              // joining collections to confirm kind='board'.
              if (sql.includes('FROM drops') && sql.includes('collection_id')) {
                if (!collectionId) return { collection_id: null, state: dropState, kind: null };
                return { collection_id: collectionId, state: dropState, kind };
              }
              if (sql.includes('FROM collections WHERE id')) {
                return {
                  id: COL_ID,
                  owner_user_id: null,
                  kind,
                  read_token_hash: 'h',
                  opens_at: null,
                  closes_at: null,
                  expires_at: '2099-01-01T00:00:00.000Z',
                  max_per_submitter: null,
                  max_total: maxTotal,
                  state: collectionState,
                };
              }
              if (sql.includes('COUNT(*) AS c')) return { c: submissionCount };
              return null;
            },
            run: async () => {
              if (sql.includes('INSERT INTO collection_submissions')) inserted.push(args);
              return {};
            },
          };
        },
      };
    },
  } as any;
  return { db, inserted };
}

function makeEvent(db: unknown, body: unknown, params = { id: DROP_ID }) {
  return {
    params,
    platform: { env: { DB: db } },
    request: new Request('https://shippie.app/b/x/pin', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.1' },
      body: JSON.stringify(body),
    }),
  } as unknown as Parameters<typeof POST>[0];
}

describe('/b/[id]/pin POST', () => {
  it('stores a sealed pin against the bound board collection (201)', async () => {
    const { db, inserted } = fakeDb();
    const res = await POST(makeEvent(db, { blob: '{"v":2,"ct":"opaque"}' }));
    expect(res.status).toBe(201);
    expect(inserted.length).toBe(1);
    expect(inserted[0]).toContain('{"v":2,"ct":"opaque"}');
  });

  it('returns 410 when the board is closed', async () => {
    const { db } = fakeDb({ collectionState: 'closed' });
    const res = await POST(makeEvent(db, { blob: 'x' }));
    expect(res.status).toBe(410);
  });

  it('returns 451 when the board drop is suspended', async () => {
    const { db } = fakeDb({ dropState: 'suspended' });
    const res = await POST(makeEvent(db, { blob: 'x' }));
    expect(res.status).toBe(451);
  });

  it('passes through 413 for an oversized pin (>64KB)', async () => {
    const { db, inserted } = fakeDb();
    const oversized = 'a'.repeat(64 * 1024 + 1);
    const res = await POST(makeEvent(db, { blob: oversized }));
    expect(res.status).toBe(413);
    expect(inserted.length).toBe(0);
  });

  it('passes through 429 when the board is full (cap exceeded)', async () => {
    // max_total=1 with one existing pin → submitToCollection returns 429
    // collection_full; submissionCount=1 still clears the rate limit.
    const { db, inserted } = fakeDb({ maxTotal: 1, submissionCount: 1 });
    const res = await POST(makeEvent(db, { blob: 'x' }));
    expect(res.status).toBe(429);
    expect(inserted.length).toBe(0);
  });

  it('rejects an empty body (400)', async () => {
    const { db } = fakeDb();
    const event = {
      params: { id: DROP_ID },
      platform: { env: { DB: db } },
      request: new Request('https://shippie.app/b/x/pin', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.1' },
        body: '',
      }),
    } as unknown as Parameters<typeof POST>[0];
    const res = await POST(event);
    expect(res.status).toBe(400);
  });

  it('404s a drop with no bound collection', async () => {
    const { db } = fakeDb({ collectionId: null });
    await expect(POST(makeEvent(db, { blob: 'x' }))).rejects.toMatchObject({ status: 404 });
  });

  it('404s a non-board (feedback) collecting drop', async () => {
    const { db } = fakeDb({ kind: 'feedback' });
    await expect(POST(makeEvent(db, { blob: 'x' }))).rejects.toMatchObject({ status: 404 });
  });
});
