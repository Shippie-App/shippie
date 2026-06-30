import { describe, expect, it } from 'bun:test';
import { wrapMasterKey, unwrapMasterKey } from './master-key';

function randomMK(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

function randomSeed(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(64));
}

const VAULT_DATA_ID = 'ns-abc123';

describe('master-key wrap/unwrap', () => {
  it('round-trips: unwrap(wrap(mk)) === mk', async () => {
    const mk = randomMK();
    const seed = randomSeed();
    const wrapped = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    const recovered = await unwrapMasterKey(wrapped, seed, VAULT_DATA_ID);
    expect(recovered).toEqual(mk);
  });

  it('rejects wrong factor seed', async () => {
    const mk = randomMK();
    const seed = randomSeed();
    const wrapped = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    await expect(unwrapMasterKey(wrapped, randomSeed(), VAULT_DATA_ID)).rejects.toThrow();
  });

  it('rejects wrong vault_data_id (AAD mismatch)', async () => {
    const mk = randomMK();
    const seed = randomSeed();
    const wrapped = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    await expect(unwrapMasterKey(wrapped, seed, 'ns-different')).rejects.toThrow();
  });

  it('wrapped output is non-deterministic (fresh nonce each call)', async () => {
    const mk = randomMK();
    const seed = randomSeed();
    const w1 = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    const w2 = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    // Nonce makes them different; both unwrap to the same mk
    expect(w1).not.toEqual(w2);
    expect(await unwrapMasterKey(w1, seed, VAULT_DATA_ID)).toEqual(mk);
    expect(await unwrapMasterKey(w2, seed, VAULT_DATA_ID)).toEqual(mk);
  });

  it('tamper in ciphertext body → throws', async () => {
    const mk = randomMK();
    const seed = randomSeed();
    const wrapped = await wrapMasterKey(mk, seed, VAULT_DATA_ID);
    const tampered = wrapped.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await expect(unwrapMasterKey(tampered, seed, VAULT_DATA_ID)).rejects.toThrow();
  });
});
