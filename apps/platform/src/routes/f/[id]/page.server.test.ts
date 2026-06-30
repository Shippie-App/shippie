/**
 * /f/[id] load — feedback-collecting gating + correct expired status.
 *
 * A collecting drop binds a feedback collection (collection_id +
 * collector_public_key_b64 present). Missing/non-collecting => 404; an
 * expired/deleted/suspended-but-PRESENT collecting drop => 410 (NOT 404), so a
 * recipient can tell "this link is over" from "this link never existed".
 */
import { describe, expect, it } from 'vitest';
import { load } from './+page.server';

const DROP_ID = 'drp-abc123def456';

/**
 * Fake D1 routed by SQL: the drops lookup (FROM drops) returns `row`; the
 * collection prompt/fields lookup (FROM collections) returns `collectionRow`.
 */
function fakeDb(row: Record<string, unknown> | null, collectionRow: Record<string, unknown> | null = null) {
  return {
    prepare(sql: string) {
      const isCollection = /FROM collections/i.test(sql);
      return { bind() { return { first: async () => (isCollection ? collectionRow : row) }; } };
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
  collector_public_key_b64: 'PUBKEY',
  expires_at: '2099-01-01T00:00:00.000Z',
};

describe('/f/[id] load', () => {
  it('returns the collector public key + prompt (drops.title fallback) for a live feedback drop', async () => {
    const data = await load(makeEvent(fakeDb(liveFeedback)));
    expect(data).toEqual({
      dropId: DROP_ID,
      collectionId: 'col-1',
      publicKeyB64: 'PUBKEY',
      prompt: 'How was it?',
      fields: null,
      expiresAt: '2099-01-01T00:00:00.000Z',
    });
  });

  it('prefers the collection prompt + returns re-validated fields', async () => {
    const stored = JSON.stringify([
      { id: 'name', label: 'Your name', type: 'text' },
      { id: 'message', label: 'Message', type: 'longtext', required: true },
    ]);
    const data = (await load(
      makeEvent(fakeDb(liveFeedback, { prompt: 'Tell us more', fields: stored })),
    )) as any;
    expect(data.prompt).toBe('Tell us more');
    // ids are re-derived from labels by validateFields (server never trusts the
    // stored id), so the slug, not the stored 'name', is what comes back.
    expect(data.fields).toEqual([
      { id: 'your-name', label: 'Your name', type: 'text' },
      { id: 'message', label: 'Message', type: 'longtext', required: true },
    ]);
  });

  it('re-validates stored fields server-side (drops an empty-label row)', async () => {
    const stored = JSON.stringify([
      { id: 'name', label: 'Your name', type: 'text' },
      { id: 'evil', label: '   ', type: 'text' },
    ]);
    const data = (await load(makeEvent(fakeDb(liveFeedback, { prompt: null, fields: stored })))) as any;
    expect(data.fields).toEqual([{ id: 'your-name', label: 'Your name', type: 'text' }]);
  });

  it('malformed stored fields JSON yields fields:null (no crash)', async () => {
    const data = (await load(
      makeEvent(fakeDb(liveFeedback, { prompt: 'P', fields: '{not valid json' })),
    )) as any;
    expect(data.fields).toBeNull();
    expect(data.prompt).toBe('P');
  });

  it('404s a missing drop', async () => {
    await expect(load(makeEvent(fakeDb(null)))).rejects.toMatchObject({ status: 404 });
  });

  it('404s a non-collecting drop (no collection bound)', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, collection_id: null, collector_public_key_b64: null }))),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('410s (not 404) an expired-but-present collecting drop', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveFeedback, expires_at: '2000-01-01T00:00:00.000Z' }))),
    ).rejects.toMatchObject({ status: 410 });
  });

  it('410s a deleted collecting drop', async () => {
    await expect(load(makeEvent(fakeDb({ ...liveFeedback, state: 'deleted' })))).rejects.toMatchObject({ status: 410 });
  });

  it('410s a suspended collecting drop', async () => {
    await expect(load(makeEvent(fakeDb({ ...liveFeedback, state: 'suspended' })))).rejects.toMatchObject({ status: 410 });
  });
});
