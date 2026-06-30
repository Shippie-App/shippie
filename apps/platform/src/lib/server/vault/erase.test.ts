import { describe, expect, it } from 'vitest';
import { eraseAccount, revokeFactorAccess } from './erase';
import { putObject } from './objects';
import { registerIdentity } from './identity';
import { issueChallenge, verifyAuth } from './auth';
import { FakeVaultDb, FakeR2, FakeKv, testIdentity, signedRegister, signMessage } from './test-helpers';
import { mintNamespace, addFactorToNamespace, putKeyWrap, getKeyWrap, eraseNamespace } from './namespace';

describe('split erase — revokeFactorAccess', () => {
  it('removes only the revoked factor, leaves namespace and other factor intact', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const ns = await mintNamespace(db, 'primary-acct', 'primary');
    await putKeyWrap(db, ns, 'primary-acct', 'wrapped-primary', 'aes-gcm-256-hkdf-sha256');
    await addFactorToNamespace(db, ns, 'backup-acct', 'backup');
    await putKeyWrap(db, ns, 'backup-acct', 'wrapped-backup', 'aes-gcm-256-hkdf-sha256');
    await r2.put(`vault/${ns}/wayfarer`, new Uint8Array([1]));

    await revokeFactorAccess(db, ns, 'backup-acct');

    // Backup factor's wrap is gone
    expect(await getKeyWrap(db, ns, 'backup-acct')).toBeNull();
    // Primary factor's wrap is intact
    expect(await getKeyWrap(db, ns, 'primary-acct')).not.toBeNull();
    // R2 object still exists (revokeFactorAccess never deletes data)
    expect(await r2.get(`vault/${ns}/wayfarer`)).not.toBeNull();
  });
});

describe('split erase — eraseNamespace', () => {
  it('erases all objects + wrap/owner rows for a namespace', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    await putKeyWrap(db, ns, 'acct-a', 'wrapped-a', 'aes-gcm-256-hkdf-sha256');
    await addFactorToNamespace(db, ns, 'acct-b', 'backup');
    await putKeyWrap(db, ns, 'acct-b', 'wrapped-b', 'aes-gcm-256-hkdf-sha256');
    await r2.put(`vault/${ns}/wayfarer`, new Uint8Array([99]));
    await r2.put(`vault/${ns}/cannon`, new Uint8Array([88]));

    await eraseNamespace(db, r2, ns);

    expect(await getKeyWrap(db, ns, 'acct-a')).toBeNull();
    expect(await getKeyWrap(db, ns, 'acct-b')).toBeNull();
    expect(await r2.get(`vault/${ns}/wayfarer`)).toBeNull();
    expect(await r2.get(`vault/${ns}/cannon`)).toBeNull();
  });
});

describe('vault erase', () => {
  it('removes everything for one account and nothing for another', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const kv = new FakeKv();
    const a = await testIdentity();
    const b = await testIdentity('legal winner thank year wave sausage worth useful legal winner thank yellow');
    await registerIdentity(db, await signedRegister(a));
    await registerIdentity(db, await signedRegister(b));

    const { nonce } = await issueChallenge(kv, a.accountId);
    await verifyAuth(db, kv, { accountId: a.accountId, nonce, sig: await signMessage(a, `shippie-vault-auth:v1:${nonce}`) });
    await putObject(db, r2, { accountId: a.accountId, appSlug: 'wayfarer', bytes: new Uint8Array([1]), ifMatch: '*' });
    await putObject(db, r2, { accountId: b.accountId, appSlug: 'wayfarer', bytes: new Uint8Array([2]), ifMatch: '*' });

    await eraseAccount(db, r2, a.accountId);

    expect(db.identities.has(a.accountId)).toBe(false);
    expect(db.identities.has(b.accountId)).toBe(true);
    expect([...db.objects.values()].some((o) => o.account_id === a.accountId)).toBe(false);
    expect([...db.objects.values()].some((o) => o.account_id === b.accountId)).toBe(true);
    expect([...db.sessions.values()].some((s) => s.account_id === a.accountId)).toBe(false);
    expect(r2.store.has(`vault/${a.accountId}/wayfarer`)).toBe(false);
    expect(r2.store.has(`vault/${b.accountId}/wayfarer`)).toBe(true);
  });
});
