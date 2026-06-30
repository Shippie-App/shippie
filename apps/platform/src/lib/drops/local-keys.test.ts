// src/lib/drops/local-keys.test.ts
import { describe, it, expect } from 'vitest';
import { saveDropKey, loadDropKey, deleteDropKey, _resetMemoryStore } from './local-keys';

describe('local-keys (memory fallback)', () => {
  it('round-trips a private key by drop id', async () => {
    _resetMemoryStore();
    const jwk = { kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'c' } as JsonWebKey;
    await saveDropKey('drp-1', jwk);
    expect(await loadDropKey('drp-1')).toEqual(jwk);
  });
  it('returns null for an unknown drop and after delete', async () => {
    _resetMemoryStore();
    expect(await loadDropKey('drp-x')).toBeNull();
    await saveDropKey('drp-2', { kty: 'EC' } as JsonWebKey);
    await deleteDropKey('drp-2');
    expect(await loadDropKey('drp-2')).toBeNull();
  });
});
