/**
 * /b/[id] load — board-ness gating.
 *
 * Board-ness is derived from a JOIN to `collections` (kind='board'). A
 * non-board, missing-key, or missing collection => 404; deleted/suspended or
 * expired => 410. Returns the group PUBLIC key + prompt + expiry (never the
 * private key or read token).
 */
import { describe, expect, it } from 'vitest';
import { load } from './+page.server';

const DROP_ID = 'drp-abc123def456';

function fakeDb(row: Record<string, unknown> | null) {
  return {
    prepare() {
      return { bind() { return { first: async () => row }; } };
    },
  } as any;
}

function makeEvent(db: unknown, id = DROP_ID) {
  return { params: { id }, platform: { env: { DB: db } } } as unknown as Parameters<typeof load>[0];
}

const liveBoard = {
  id: DROP_ID,
  state: 'live',
  title: 'Wedding wishes',
  collection_id: 'col-1',
  collector_public_key_b64: 'PUBKEY',
  expires_at: '2099-01-01T00:00:00.000Z',
  kind: 'board',
};

describe('/b/[id] load', () => {
  it('returns the group public key + prompt for a live board', async () => {
    const data = await load(makeEvent(fakeDb(liveBoard)));
    expect(data).toEqual({
      dropId: DROP_ID,
      collectionId: 'col-1',
      publicKeyB64: 'PUBKEY',
      prompt: 'Wedding wishes',
      expiresAt: '2099-01-01T00:00:00.000Z',
    });
  });

  it('404s a missing drop', async () => {
    await expect(load(makeEvent(fakeDb(null)))).rejects.toMatchObject({ status: 404 });
  });

  it('404s a non-board (feedback) collecting drop', async () => {
    await expect(load(makeEvent(fakeDb({ ...liveBoard, kind: 'feedback' })))).rejects.toMatchObject({ status: 404 });
  });

  it('410s an expired board', async () => {
    await expect(
      load(makeEvent(fakeDb({ ...liveBoard, expires_at: '2000-01-01T00:00:00.000Z' }))),
    ).rejects.toMatchObject({ status: 410 });
  });

  it('410s a deleted board', async () => {
    await expect(load(makeEvent(fakeDb({ ...liveBoard, state: 'deleted' })))).rejects.toMatchObject({ status: 410 });
  });
});
