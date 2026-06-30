/**
 * /f/[id]/respond POST — sealed feedback submission.
 *
 * Asserts the endpoint resolves the bound collection from the DROP id (so a
 * submitter can't target an arbitrary collection), stores the opaque blob, and
 * maps submitToCollection's statuses straight through (201 stored, 410 closed).
 */
import { describe, expect, it } from 'vitest';
import { POST } from './+server';

const DROP_ID = 'drp-abc123def456';
const COL_ID = 'col-abc123def456';

/** A fake D1 modelling one drop + its open/closed collection. */
function fakeDb(
  opts: {
    dropState?: string;
    collectionState?: string;
    collectionId?: string | null;
    collectionKind?: string;
    maxTotal?: number | null;
    submissionCount?: number;
  } = {},
) {
  const dropState = opts.dropState ?? 'live';
  const collectionState = opts.collectionState ?? 'open';
  const collectionKind = opts.collectionKind ?? 'feedback';
  const collectionId = opts.collectionId === undefined ? COL_ID : opts.collectionId;
  const maxTotal = opts.maxTotal ?? null;
  const submissionCount = opts.submissionCount ?? 0;
  const inserted: unknown[][] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              if (sql.includes('FROM drops d LEFT JOIN collections')) {
                return { collection_id: collectionId, state: dropState, kind: collectionId ? collectionKind : null };
              }
              if (sql.includes('FROM collections WHERE id')) {
                return {
                  id: COL_ID,
                  owner_user_id: null,
                  kind: 'feedback',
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
    request: new Request('https://shippie.app/f/x/respond', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.1' },
      body: JSON.stringify(body),
    }),
  } as unknown as Parameters<typeof POST>[0];
}

describe('/f/[id]/respond POST', () => {
  it('stores a sealed blob against the bound collection (201)', async () => {
    const { db, inserted } = fakeDb();
    const res = await POST(makeEvent(db, { blob: '{"v":1,"ct":"opaque"}' }));
    expect(res.status).toBe(201);
    expect(inserted.length).toBe(1);
    // The stored blob is exactly what was POSTed (opaque passthrough).
    expect(inserted[0]).toContain('{"v":1,"ct":"opaque"}');
  });

  it('returns 410 when the collection is closed', async () => {
    const { db } = fakeDb({ collectionState: 'closed' });
    const res = await POST(makeEvent(db, { blob: 'x' }));
    expect(res.status).toBe(410);
  });

  it('returns 451 when the drop is suspended', async () => {
    const { db } = fakeDb({ dropState: 'suspended' });
    const res = await POST(makeEvent(db, { blob: 'x' }));
    expect(res.status).toBe(451);
  });

  it('passes through 413 for an oversized blob (>64KB)', async () => {
    const { db, inserted } = fakeDb();
    // 64KB + 1 byte: submitToCollection rejects before any insert.
    const oversized = 'a'.repeat(64 * 1024 + 1);
    const res = await POST(makeEvent(db, { blob: oversized }));
    expect(res.status).toBe(413);
    expect(inserted.length).toBe(0);
  });

  it('passes through 429 when the collection is full (cap exceeded)', async () => {
    // max_total=1 with one existing submission → submitToCollection returns 429
    // collection_full. submissionCount=1 still clears the 30/hr rate limit, so
    // the 429 we observe is the service cap passing straight through.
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
      request: new Request('https://shippie.app/f/x/respond', {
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

  it('404s a board-mode collection (feedback path only)', async () => {
    const { db, inserted } = fakeDb({ collectionKind: 'board' });
    await expect(POST(makeEvent(db, { blob: 'x' }))).rejects.toMatchObject({ status: 404 });
    expect(inserted.length).toBe(0);
  });
});
