import { describe, expect, it } from 'vitest';
import { issueChallenge, verifyAuth, authenticateVaultBearer, revokeSession } from './auth';
import { registerIdentity } from './identity';
import { FakeVaultDb, FakeKv, testIdentity, signedRegister, signMessage } from './test-helpers';

async function setup() {
  const db = new FakeVaultDb();
  const kv = new FakeKv();
  const id = await testIdentity();
  await registerIdentity(db, await signedRegister(id));
  return { db, kv, id };
}

async function authToken(db: FakeVaultDb, kv: FakeKv, id: Awaited<ReturnType<typeof testIdentity>>) {
  const { nonce } = await issueChallenge(kv, id.accountId);
  const sig = await signMessage(id, `shippie-vault-auth:v1:${nonce}`);
  return verifyAuth(db, kv, { accountId: id.accountId, nonce, sig });
}

describe('vault auth (signature challenge)', () => {
  it('challenge → auth → bearer resolves the accountId', async () => {
    const { db, kv, id } = await setup();
    const result = await authToken(db, kv, id);
    expect('token' in result).toBe(true);
    if ('token' in result) {
      const resolved = await authenticateVaultBearer(db, result.token);
      expect(resolved?.accountId).toBe(id.accountId);
    }
  });

  it('rejects a replayed nonce (single-use)', async () => {
    const { db, kv, id } = await setup();
    const { nonce } = await issueChallenge(kv, id.accountId);
    const sig = await signMessage(id, `shippie-vault-auth:v1:${nonce}`);
    const first = await verifyAuth(db, kv, { accountId: id.accountId, nonce, sig });
    expect('token' in first).toBe(true);
    const second = await verifyAuth(db, kv, { accountId: id.accountId, nonce, sig });
    expect(second).toEqual({ error: 'bad-nonce' });
  });

  it('rejects a signature from a different key', async () => {
    const { db, kv, id } = await setup();
    const other = await testIdentity('legal winner thank year wave sausage worth useful legal winner thank yellow');
    const { nonce } = await issueChallenge(kv, id.accountId);
    const wrongSig = await signMessage(other, `shippie-vault-auth:v1:${nonce}`);
    const result = await verifyAuth(db, kv, { accountId: id.accountId, nonce, sig: wrongSig });
    expect(result).toEqual({ error: 'bad-signature' });
  });

  it('rejects an unknown nonce', async () => {
    const { db, kv, id } = await setup();
    const sig = await signMessage(id, 'shippie-vault-auth:v1:ghost');
    const result = await verifyAuth(db, kv, { accountId: id.accountId, nonce: 'ghost', sig });
    expect(result).toEqual({ error: 'bad-nonce' });
  });

  it('rejects a revoked token', async () => {
    const { db, kv, id } = await setup();
    const result = await authToken(db, kv, id);
    if (!('token' in result)) throw new Error('expected token');
    await revokeSession(db, result.token);
    expect(await authenticateVaultBearer(db, result.token)).toBeNull();
  });

  it('rejects an expired token', async () => {
    const { db, kv, id } = await setup();
    const result = await authToken(db, kv, id);
    if (!('token' in result)) throw new Error('expected token');
    // Force-expire the session row.
    const { sha256Hex } = await import('./crypto');
    const row = db.sessions.get(await sha256Hex(result.token));
    if (row) row.expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await authenticateVaultBearer(db, result.token)).toBeNull();
  });

  it('a non-vault token returns null', async () => {
    const { db } = await setup();
    expect(await authenticateVaultBearer(db, 'shpa_notavaulttoken')).toBeNull();
  });
});
