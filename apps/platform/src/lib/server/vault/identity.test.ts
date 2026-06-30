import { describe, expect, it } from 'vitest';
import { registerIdentity, lookupIdentity } from './identity';
import { FakeVaultDb, testIdentity, signedRegister } from './test-helpers';

describe('vault identity register', () => {
  it('registers and returns the accountId matching the client-derived one', async () => {
    const db = new FakeVaultDb();
    const id = await testIdentity();
    const payload = await signedRegister(id);
    const result = await registerIdentity(db, payload);
    expect('accountId' in result).toBe(true);
    if ('accountId' in result) {
      expect(result.accountId).toBe(id.accountId); // server/client parity
    }
    const row = await lookupIdentity(db, id.accountId);
    expect(row?.signingPubkey).toBe(payload.signingPubkey);
  });

  it('rejects a tampered signature', async () => {
    const db = new FakeVaultDb();
    const id = await testIdentity();
    const payload = await signedRegister(id);
    const tampered = { ...payload, sig: payload.sig.slice(0, -2) + (payload.sig.endsWith('A') ? 'B' : 'A') };
    const result = await registerIdentity(db, tampered);
    expect(result).toEqual({ error: 'bad-signature' });
    expect(db.identities.size).toBe(0);
  });

  it('is idempotent (re-register → same accountId, one row)', async () => {
    const db = new FakeVaultDb();
    const id = await testIdentity();
    const payload = await signedRegister(id);
    const a = await registerIdentity(db, payload);
    const b = await registerIdentity(db, payload);
    expect(a).toEqual(b);
    expect(db.identities.size).toBe(1);
  });

  it('lookup returns null for an unknown account', async () => {
    const db = new FakeVaultDb();
    expect(await lookupIdentity(db, 'nope')).toBeNull();
  });
});
