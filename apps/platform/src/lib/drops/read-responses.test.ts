import { describe, it, expect } from 'vitest';
import { generateCollectorKeypair, sealSubmission } from '$lib/collections/sealed-collection-client';
import {
  fetchAndDecryptResponses,
  readKeyMaterialFromHash,
  serializeResponsesForDownload,
} from './read-responses';

describe('readKeyMaterialFromHash', () => {
  it('extracts rt + k from a read-link fragment', () => {
    const { rt, k } = readKeyMaterialFromHash('#rt=shpc_abc&k=ENCODED');
    expect(rt).toBe('shpc_abc');
    expect(k).toBe('ENCODED');
  });
  it('returns nulls when the hash is empty', () => {
    expect(readKeyMaterialFromHash('')).toEqual({ rt: null, k: null });
  });
});

describe('fetchAndDecryptResponses', () => {
  it('fetches ciphertext (with the read-token header) and decrypts locally', async () => {
    const { publicKeyB64, privateKeyJwk } = await generateCollectorKeypair();
    const collectionId = 'col-abc123def456';
    const blob = await sealSubmission({ collectorPublicKeyB64: publicKeyB64, collectionId, plaintext: 'loved it' });

    let sentHeader: string | null = null;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sentHeader = (init?.headers as Record<string, string>)?.['x-collection-read-token'] ?? null;
      return new Response(
        JSON.stringify({ submissions: [{ id: 'csub-1', blob, createdAt: '2026-06-17T00:00:00.000Z' }] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const responses = await fetchAndDecryptResponses({
      collectionId,
      privateKeyJwk,
      readToken: 'shpc_token',
      fetchImpl,
    });
    expect(sentHeader).toBe('shpc_token');
    expect(responses).toHaveLength(1);
    expect(responses[0].text).toBe('loved it');
  });

  it('skips a blob it cannot decrypt instead of throwing', async () => {
    const good = await generateCollectorKeypair();
    const wrong = await generateCollectorKeypair();
    const collectionId = 'col-abc123def456';
    const blob = await sealSubmission({ collectorPublicKeyB64: good.publicKeyB64, collectionId, plaintext: 'secret' });

    const fetchImpl = (async () =>
      new Response(JSON.stringify({ submissions: [{ id: 'csub-1', blob, createdAt: 't' }] }), {
        status: 200,
      })) as unknown as typeof fetch;

    const responses = await fetchAndDecryptResponses({
      collectionId,
      privateKeyJwk: wrong.privateKeyJwk,
      fetchImpl,
    });
    expect(responses).toEqual([]);
  });

  it('throws a friendly error on an HTTP failure', async () => {
    const { privateKeyJwk } = await generateCollectorKeypair();
    const fetchImpl = (async () => new Response('nope', { status: 403 })) as unknown as typeof fetch;
    await expect(
      fetchAndDecryptResponses({ collectionId: 'col-abc123def456', privateKeyJwk, fetchImpl }),
    ).rejects.toThrow(/error 403/);
  });
});

describe('serializeResponsesForDownload', () => {
  it('produces parseable JSON carrying the plaintext responses', () => {
    const json = serializeResponsesForDownload('drp-abc123def456', [
      { id: 'csub-1', createdAt: 't', text: 'hi' },
    ]);
    const parsed = JSON.parse(json);
    expect(parsed.dropId).toBe('drp-abc123def456');
    expect(parsed.responseCount).toBe(1);
    expect(parsed.responses[0].text).toBe('hi');
  });
});
