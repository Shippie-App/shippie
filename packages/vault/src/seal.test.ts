import { describe, expect, it } from 'bun:test';
import { sealTo, openSealed } from './seal';
import { deriveIdentity } from './keys';
import { mnemonicToSeed, generateMnemonic } from './mnemonic';

async function identity(phrase: string) {
  return deriveIdentity(mnemonicToSeed(phrase));
}

describe('seal-to-identity (ECIES)', () => {
  it('round-trips to a recipient identity', async () => {
    const recip = await identity('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    const msg = new TextEncoder().encode('a sealed message');
    const env = await sealTo(recip.encryption.publicRaw, msg, 'drop:abc');
    const out = await openSealed(env, recip.encryption.jwk, 'drop:abc');
    expect(new TextDecoder().decode(out)).toBe('a sealed message');
  });
  it('rejects tampered ciphertext', async () => {
    const recip = await identity(generateMnemonic());
    const env = await sealTo(recip.encryption.publicRaw, new TextEncoder().encode('x'), 'ctx');
    const tampered = { ...env, ct: env.ct.slice(0, -2) + (env.ct.endsWith('A') ? 'B' : 'A') };
    await expect(openSealed(tampered, recip.encryption.jwk, 'ctx')).rejects.toThrow();
  });
  it('rejects a different recipient key', async () => {
    const a = await identity(generateMnemonic());
    const b = await identity(generateMnemonic());
    const env = await sealTo(a.encryption.publicRaw, new TextEncoder().encode('x'), 'ctx');
    await expect(openSealed(env, b.encryption.jwk, 'ctx')).rejects.toThrow();
  });
  it('rejects a wrong context (AAD binding)', async () => {
    const recip = await identity(generateMnemonic());
    const env = await sealTo(recip.encryption.publicRaw, new TextEncoder().encode('x'), 'ctx-a');
    await expect(openSealed(env, recip.encryption.jwk, 'ctx-b')).rejects.toThrow();
  });
});
