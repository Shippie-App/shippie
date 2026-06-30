import { describe, expect, it } from 'vitest';
import { rateKey, checkVaultRateLimit } from './abuse';
import { FakeKv } from './test-helpers';

describe('vault abuse controls', () => {
  it('rate key is salted (never the raw ip)', async () => {
    const k = await rateKey('auth', '1.2.3.4', 'secret');
    expect(k).not.toBeNull();
    expect(k).not.toContain('1.2.3.4');
    expect(k!.startsWith('vault:rl:auth:')).toBe(true);
  });
  it('returns null (degrade open) without a secret', async () => {
    expect(await rateKey('auth', '1.2.3.4', undefined)).toBeNull();
  });
  it('a null key allows (degrade open)', async () => {
    expect(await checkVaultRateLimit(new FakeKv(), null, 1, 60)).toBe(true);
  });
  it('blocks once over the limit', async () => {
    const kv = new FakeKv();
    const key = (await rateKey('auth', '9.9.9.9', 'secret'))!;
    expect(await checkVaultRateLimit(kv, key, 2, 60)).toBe(true);
    expect(await checkVaultRateLimit(kv, key, 2, 60)).toBe(true);
    expect(await checkVaultRateLimit(kv, key, 2, 60)).toBe(false);
  });
});
