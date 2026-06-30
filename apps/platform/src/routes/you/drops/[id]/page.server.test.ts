/**
 * /you/drops/[id] load — the creator's PRIVATE feedback-read page.
 *
 * Mirrors the /b/[id] harness but for SINGLE-AUTHOR feedback collection
 * (collection kind='feedback', not 'board'). Returns only server-visible
 * metadata: drop id, collection id, prompt, expiry, and a submission COUNT.
 * NEVER a key, read token, or plaintext — those live only in the URL #fragment
 * and are read client-side. A non-feedback / missing drop => 404; deleted /
 * suspended / expired => 410.
 */
import { describe, expect, it } from 'vitest';
import { load } from './+page.server';

const DROP_ID = 'drp-abc123def456';

/**
 * Fake D1 that routes by SQL: the metadata JOIN returns `row`, the
 * submission-count COUNT(*) returns `{ c: count }`.
 */
function fakeDb(row: Record<string, unknown> | null, count = 0) {
  return {
    prepare(sql: string) {
      const isCount = /COUNT\(\*\)/i.test(sql);
      return {
        bind() {
          return { first: async () => (isCount ? { c: count } : row) };
        },
      };
    },
  } as any;
}

function makeEvent(db: unknown, id = DROP_ID) {
  return { params: { id }, platform: { env: { DB: db } } } as unknown as Parameters<typeof load>[0];
}

const liveFeedback = {
  id: DROP_ID,
  state: 'live',
  title: 'How was it?',
  collection_id: 'col-1',
  expires_at: '2099-01-01T00:00:00.000Z',
  kind: 'feedback',
  prompt: null,
  fields: null,
};

describe('/you/drops/[id] load', () => {
  it('returns the feedback drop meta + response count for a live drop', async () => {
    const data = await load(makeEvent(fakeDb(liveFeedback, 3)));
    expect(data).toEqual({
      drop: {
        id: DROP_ID,
        collectionId: 'col-1',
        collectMode: 'feedback',
        prompt: 'How was it?',
        fields: null,
        expiresAt: '2099-01-01T00:00:00.000Z',
        responseCount: 3,
      },
    });
  });

  it('prefers the collection prompt + exposes re-validated fields to the view', async () => {
    const stored = JSON.stringify([{ id: 'rating', label: 'Rating', type: 'text' }]);
    const data = (await load(
      makeEvent(fakeDb({ ...liveFeedback, prompt: 'How did we do?', fields: stored }, 2)),
    )) as any;
    expect(data.drop.prompt).toBe('How did we do?');
    expect(data.drop.fields).toEqual([{ id: 'rating', label: 'Rating', type: 'text' }]);
  });

  it('malformed stored fields JSON yields drop.fields:null (no crash)', async () => {
    const data = (await load(
      makeEvent(fakeDb({ ...liveFeedback, fields: '{nope' }, 1)),
    )) as any;
    expect(data.drop.fields).toBeNull();
  });

  it('never returns a key, read token, or plaintext', async () => {
    const data = await load(makeEvent(fakeDb(liveFeedback, 1)));
    const serialized = JSON.stringify(data);
    expect(serialized).not.toMatch(/rt=|"k"|privateKey|readToken|blob/i);
  });

  it('404s a missing drop', async () => {
    await expect(load(makeEvent(fakeDb(null)))).rejects.toMatchObject({ status: 404 });
  });

  it('404s a board (non-feedback) collecting drop', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, kind: 'board' }))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('404s a non-collecting drop (no collection)', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, collection_id: null, kind: null }))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('410s an expired drop', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, expires_at: '2000-01-01T00:00:00.000Z' }))),
    ).rejects.toMatchObject({ status: 410 });
  });

  it('410s a deleted drop', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, state: 'deleted' }))),
    ).rejects.toMatchObject({ status: 410 });
  });

  it('404s a malformed id (no DB query)', async () => {
    await expect(load(makeEvent(fakeDb(liveFeedback), 'not-a-drop-id'))).rejects.toMatchObject({
      status: 404,
    });
  });
});
