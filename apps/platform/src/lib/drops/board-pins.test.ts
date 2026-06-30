// src/lib/drops/board-pins.test.ts
import { describe, it, expect } from 'vitest';
import { generateCollectorKeypair } from '$lib/collections/sealed-collection-client';
import {
  BOARD_READER_ID,
  fetchAndDecryptPins,
  readBoardKeyMaterialFromHash,
  sealBoardPin,
  serializePinsForDownload,
} from './board-pins';

const COL = 'col-board-1';

describe('board-pins reader id', () => {
  it("seals and opens with the literal reader id 'board'", () => {
    expect(BOARD_READER_ID).toBe('board');
  });
});

describe('board-pins seal/read round-trip (envelope, reader=board)', () => {
  it('only the group private key recovers a pin; ciphertext reveals nothing', async () => {
    const { publicKeyB64, privateKeyJwk } = await generateCollectorKeypair();
    const blob = await sealBoardPin({ groupPublicKeyB64: publicKeyB64, collectionId: COL, text: 'meet at 7' });
    // Server stores `blob` verbatim — assert it leaks no plaintext.
    expect(blob).not.toContain('meet at 7');

    const fetchImpl = fakeFetch([{ id: 's1', blob, createdAt: '2026-06-17T10:00:00.000Z' }]);
    const pins = await fetchAndDecryptPins({ collectionId: COL, privateKeyJwk, readToken: 'shpc_x', fetchImpl });
    expect(pins).toEqual([{ id: 's1', createdAt: '2026-06-17T10:00:00.000Z', text: 'meet at 7' }]);
  });

  it('renders newest first and skips blobs the key cannot open', async () => {
    const group = await generateCollectorKeypair();
    const other = await generateCollectorKeypair();
    const a = await sealBoardPin({ groupPublicKeyB64: group.publicKeyB64, collectionId: COL, text: 'older' });
    const b = await sealBoardPin({ groupPublicKeyB64: group.publicKeyB64, collectionId: COL, text: 'newer' });
    const foreign = await sealBoardPin({ groupPublicKeyB64: other.publicKeyB64, collectionId: COL, text: 'not mine' });

    const fetchImpl = fakeFetch([
      { id: 'a', blob: a, createdAt: '2026-06-17T09:00:00.000Z' },
      { id: 'b', blob: b, createdAt: '2026-06-17T11:00:00.000Z' },
      { id: 'f', blob: foreign, createdAt: '2026-06-17T12:00:00.000Z' },
    ]);
    const pins = await fetchAndDecryptPins({ collectionId: COL, privateKeyJwk: group.privateKeyJwk, fetchImpl });
    // Newest first; the foreign pin is silently skipped.
    expect(pins.map((p) => p.text)).toEqual(['newer', 'older']);
  });

  it('throws a friendly error on an HTTP failure', async () => {
    const { privateKeyJwk } = await generateCollectorKeypair();
    const fetchImpl = (async () => new Response('nope', { status: 410 })) as unknown as typeof fetch;
    await expect(fetchAndDecryptPins({ collectionId: COL, privateKeyJwk, fetchImpl })).rejects.toThrow(/410/);
  });
});

describe('board-pins helpers', () => {
  it('parses rt + k from the invite-link hash', () => {
    expect(readBoardKeyMaterialFromHash('#rt=tok&k=KEY')).toEqual({ rt: 'tok', k: 'KEY' });
    expect(readBoardKeyMaterialFromHash('')).toEqual({ rt: null, k: null });
  });

  it('serializes pins for a local download', () => {
    const json = serializePinsForDownload('drp-1', [{ id: 's1', createdAt: 't', text: 'hi' }]);
    const parsed = JSON.parse(json) as { dropId: string; pinCount: number; pins: unknown[] };
    expect(parsed.dropId).toBe('drp-1');
    expect(parsed.pinCount).toBe(1);
    expect(parsed.pins.length).toBe(1);
  });
});

function fakeFetch(submissions: Array<{ id: string; blob: string; createdAt: string }>): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ submissions }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;
}
