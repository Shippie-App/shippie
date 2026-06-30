import { describe, expect, it } from 'vitest';
import { putObject, getObject, listObjects, deleteObject, MAX_VAULT_OBJECT_BYTES } from './objects';
import { FakeVaultDb, FakeR2 } from './test-helpers';
import { mintNamespace } from './namespace';

const ACC = 'acct-1';

describe('vault objects', () => {
  it('put then get round-trips', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const res = await putObject(db, r2, { accountId: ACC, appSlug: 'wayfarer', bytes, ifMatch: '*' });
    expect('contentHash' in res).toBe(true);
    expect(await getObject(db, r2, ACC, 'wayfarer')).toEqual(bytes);
  });

  it('rejects oversize', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const big = new Uint8Array(MAX_VAULT_OBJECT_BYTES + 1);
    expect(await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: big, ifMatch: '*' })).toEqual({ tooLarge: true });
  });

  it('first write requires * ifMatch', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    expect(await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: new Uint8Array([1]), ifMatch: 'x' })).toEqual({ conflict: true });
  });

  it('If-Match guards against clobbering a newer backup', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const first = await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: new Uint8Array([1]), ifMatch: '*' });
    if (!('contentHash' in first)) throw new Error('expected hash');
    expect(await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: new Uint8Array([2]), ifMatch: 'stale' })).toEqual({ conflict: true });
    const ok = await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: new Uint8Array([2]), ifMatch: first.contentHash });
    expect('contentHash' in ok).toBe(true);
  });

  it('list returns metadata only (no bytes)', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    await putObject(db, r2, { accountId: ACC, appSlug: 'wayfarer', bytes: new Uint8Array([1, 2, 3]), ifMatch: '*' });
    const list = await listObjects(db, ACC);
    expect(list).toHaveLength(1);
    expect(list[0]!.app_slug).toBe('wayfarer');
    expect(list[0]!.size).toBe(3);
    expect('data' in list[0]!).toBe(false);
  });

  it('delete removes R2 + row', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    await putObject(db, r2, { accountId: ACC, appSlug: 'w', bytes: new Uint8Array([1]), ifMatch: '*' });
    await deleteObject(db, r2, ACC, 'w');
    expect(await getObject(db, r2, ACC, 'w')).toBeNull();
    expect(await listObjects(db, ACC)).toHaveLength(0);
  });
});

describe('getObject namespace auth', () => {
  it('returns null when caller is not in vault_data_owners (namespace-auth DENIES)', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    // Put object under a namespace key directly — no owner registered
    await r2.put('vault/ns-xyz/wayfarer', new Uint8Array([9]));
    const result = await getObject(db, r2, 'acct-1', 'wayfarer', 'ns-xyz');
    expect(result).toBeNull();
  });

  it('returns bytes when caller IS registered in vault_data_owners', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const bytes = new Uint8Array([42, 43]);
    // Mint namespace so acct-1 is a primary owner
    const ns = await mintNamespace(db, 'acct-1', 'primary');
    await r2.put(`vault/${ns}/wayfarer`, bytes);
    const result = await getObject(db, r2, 'acct-1', 'wayfarer', ns);
    expect(result).toEqual(bytes);
  });

  it('v2 legacy fallback: no vaultDataId arg → reads from account_id R2 path', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const bytes = new Uint8Array([7]);
    await r2.put('vault/acct-1/wayfarer', bytes);
    expect(await getObject(db, r2, 'acct-1', 'wayfarer')).toEqual(bytes);
  });

  it('namespace-keyed getObject falls back to legacy account path when namespace object is missing', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const bytes = new Uint8Array([55]);
    const ns = await mintNamespace(db, 'acct-1', 'primary');
    // Only the legacy path has the object (not yet migrated)
    await r2.put('vault/acct-1/wayfarer', bytes);
    // Namespace-keyed get should fall back to legacy path since acct-1 is owner
    const result = await getObject(db, r2, 'acct-1', 'wayfarer', ns);
    expect(result).toEqual(bytes);
  });

  it('putObject with vaultDataId stores under namespace R2 key', async () => {
    const db = new FakeVaultDb();
    const r2 = new FakeR2();
    const ns = await mintNamespace(db, 'acct-1', 'primary');
    const bytes = new Uint8Array([1, 2, 3]);
    await putObject(db, r2, { accountId: 'acct-1', appSlug: 'wayfarer', bytes, ifMatch: '*', vaultDataId: ns });
    // Should be stored under namespace key
    expect(r2.store.has(`vault/${ns}/wayfarer`)).toBe(true);
    // Legacy path should NOT have it (B1 policy — new writes go to namespace)
    expect(r2.store.has(`vault/acct-1/wayfarer`)).toBe(false);
  });
});
