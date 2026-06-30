// src/lib/collections/drop-collect-roundtrip.test.ts
import { describe, it, expect } from 'vitest';
import { generateCollectorKeypair, sealSubmission, openSubmission } from './sealed-collection-client';

describe('drop-bound feedback is server-blind', () => {
  it('only the private key recovers plaintext; ciphertext reveals nothing', async () => {
    const { publicKeyB64, privateKeyJwk } = await generateCollectorKeypair();
    const collectionId = 'col-123';
    const blob = await sealSubmission({ collectorPublicKeyB64: publicKeyB64, collectionId, plaintext: 'loved the deck' });
    // The server stores `blob` verbatim — assert it contains no plaintext.
    expect(blob).not.toContain('loved the deck');
    const recovered = await openSubmission({ privateKeyJwk, collectionId, blob });
    expect(recovered).toBe('loved the deck');
  });
  it('a wrong key cannot open it', async () => {
    const a = await generateCollectorKeypair();
    const b = await generateCollectorKeypair();
    const blob = await sealSubmission({ collectorPublicKeyB64: a.publicKeyB64, collectionId: 'c', plaintext: 'secret' });
    await expect(openSubmission({ privateKeyJwk: b.privateKeyJwk, collectionId: 'c', blob })).rejects.toThrow();
  });
});
