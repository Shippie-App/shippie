import { describe, expect, it } from 'vitest';
import {
  mintNamespace,
  addFactorToNamespace,
  getNamespacesForAccount,
  putKeyWrap,
  getKeyWrap,
  revokeFactorAccess,
  eraseNamespace,
} from './namespace';
import { FakeVaultDb, FakeR2 } from './test-helpers';

describe('mintNamespace', () => {
  it('creates a namespace on first call, returns same id on second call (idempotent)', async () => {
    const db = new FakeVaultDb();
    const id1 = await mintNamespace(db, 'acct-a', 'primary');
    const id2 = await mintNamespace(db, 'acct-a', 'primary');
    expect(id1).toBe(id2);
    expect(typeof id1).toBe('string');
    expect(id1.length).toBeGreaterThan(10);
  });

  it('different accounts get different namespaces', async () => {
    const db = new FakeVaultDb();
    const ns1 = await mintNamespace(db, 'acct-a', 'primary');
    const ns2 = await mintNamespace(db, 'acct-b', 'primary');
    expect(ns1).not.toBe(ns2);
  });

  it('returns object with vaultDataId', async () => {
    const db = new FakeVaultDb();
    const result = await mintNamespace(db, 'acct-a', 'primary');
    expect(typeof result).toBe('string');
  });
});

describe('addFactorToNamespace + getKeyWrap', () => {
  it('stores and retrieves a wrapped key', async () => {
    const db = new FakeVaultDb();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    const wrappedMk = 'base64urlWrappedBytes';
    await addFactorToNamespace(db, ns, 'acct-b', 'backup');
    await putKeyWrap(db, ns, 'acct-b', wrappedMk, 'aes-gcm-256-hkdf-sha256');
    const row = await getKeyWrap(db, ns, 'acct-b');
    expect(row).not.toBeNull();
    expect(row!.wrappedMk).toBe(wrappedMk);
    expect(row!.alg).toBe('aes-gcm-256-hkdf-sha256');
  });

  it('returns null for unknown factor', async () => {
    const db = new FakeVaultDb();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    expect(await getKeyWrap(db, ns, 'nobody')).toBeNull();
  });

  it('putKeyWrap is idempotent (upserts)', async () => {
    const db = new FakeVaultDb();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    await putKeyWrap(db, ns, 'acct-a', 'wrapped-v1', 'aes-gcm-256-hkdf-sha256');
    await putKeyWrap(db, ns, 'acct-a', 'wrapped-v2', 'aes-gcm-256-hkdf-sha256');
    const row = await getKeyWrap(db, ns, 'acct-a');
    expect(row!.wrappedMk).toBe('wrapped-v2');
  });
});

describe('getNamespacesForAccount', () => {
  it('returns namespaces the account is an owner of', async () => {
    const db = new FakeVaultDb();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    await addFactorToNamespace(db, ns, 'acct-b', 'backup');
    const aNamespaces = await getNamespacesForAccount(db, 'acct-a');
    expect(aNamespaces.some((n) => n.vaultDataId === ns && n.role === 'primary')).toBe(true);
    const bNamespaces = await getNamespacesForAccount(db, 'acct-b');
    expect(bNamespaces.some((n) => n.vaultDataId === ns && n.role === 'backup')).toBe(true);
  });

  it('returns empty array for unknown account', async () => {
    const db = new FakeVaultDb();
    expect(await getNamespacesForAccount(db, 'nobody')).toEqual([]);
  });
});

describe('revokeFactorAccess', () => {
  it('removes only the revoked factor, leaves other factors and R2 objects intact', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    await putKeyWrap(db, ns, 'acct-a', 'wrapped-a', 'aes-gcm-256-hkdf-sha256');
    await addFactorToNamespace(db, ns, 'acct-b', 'backup');
    await putKeyWrap(db, ns, 'acct-b', 'wrapped-b', 'aes-gcm-256-hkdf-sha256');
    await r2.put(`vault/${ns}/wayfarer`, new Uint8Array([1, 2, 3]));

    await revokeFactorAccess(db, ns, 'acct-b');

    // Backup factor is gone
    expect(await getKeyWrap(db, ns, 'acct-b')).toBeNull();
    // Primary still has access
    expect(await getKeyWrap(db, ns, 'acct-a')).not.toBeNull();
    // R2 object still exists (data NOT erased by factor revoke)
    expect(await r2.get(`vault/${ns}/wayfarer`)).not.toBeNull();
  });
});

describe('eraseNamespace', () => {
  it('removes all wraps, owners, and R2 objects for a namespace', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const ns = await mintNamespace(db, 'acct-a', 'primary');
    await putKeyWrap(db, ns, 'acct-a', 'wrapped-a', 'aes-gcm-256-hkdf-sha256');
    await addFactorToNamespace(db, ns, 'acct-b', 'backup');
    await putKeyWrap(db, ns, 'acct-b', 'wrapped-b', 'aes-gcm-256-hkdf-sha256');
    await r2.put(`vault/${ns}/wayfarer`, new Uint8Array([1, 2, 3]));

    await eraseNamespace(db, r2, ns);

    expect(await getKeyWrap(db, ns, 'acct-a')).toBeNull();
    expect(await getKeyWrap(db, ns, 'acct-b')).toBeNull();
    expect(await r2.get(`vault/${ns}/wayfarer`)).toBeNull();
    expect(await getNamespacesForAccount(db, 'acct-a')).toEqual([]);
  });
});
