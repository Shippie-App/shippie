/**
 * Tests for namespace-scoped routes:
 *   GET/PUT /__shippie/vault/namespace/[id]/object/[slug]
 *   PUT     /__shippie/vault/namespace/[id]/factor/[accountId]
 *   DELETE  /__shippie/vault/namespace/[id]/wrap
 *
 * All tests exercise the HTTP surface, not the underlying logic (which is
 * covered in namespace.test.ts and objects.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { GET as nsObjectGET, PUT as nsObjectPUT } from './object/[slug]/+server';
import { PUT as nsFactorPUT } from './factor/[accountId]/+server';
import { DELETE as nsWrapDELETE } from './wrap/+server';
import { POST as namespacePOST } from '../+server';
import {
  FakeVaultDb,
  FakeR2,
  FakeKv,
  testIdentity,
  signedRegister,
  signMessage,
} from '../../../../../lib/server/vault/test-helpers';
import { POST as identityPOST } from '../../identity/+server';
import { POST as challengePOST } from '../../challenge/+server';
import { POST as authPOST } from '../../auth/+server';

function makeEnv() {
  return { DB: new FakeVaultDb(), DOCUMENTS: new FakeR2(), CACHE: new FakeKv(), AUTH_SECRET: 'test-secret' };
}

interface EventOpts {
  method: string;
  jsonBody?: unknown;
  bodyBytes?: Uint8Array;
  headers?: Record<string, string>;
  params?: Record<string, string>;
}

function event(env: ReturnType<typeof makeEnv>, opts: EventOpts): any {
  const headers = new Headers(opts.headers ?? {});
  let body: BodyInit | undefined;
  if (opts.jsonBody !== undefined) {
    body = JSON.stringify(opts.jsonBody);
    headers.set('content-type', 'application/json');
  } else if (opts.bodyBytes) {
    const ab = new ArrayBuffer(opts.bodyBytes.byteLength);
    new Uint8Array(ab).set(opts.bodyBytes);
    body = ab;
  }
  const request = new Request('http://localhost/__shippie/vault/namespace', {
    method: opts.method,
    body,
    headers,
  });
  return { platform: { env }, request, params: opts.params ?? {}, getClientAddress: () => '1.2.3.4' };
}

/** Register + auth a test identity, returning { id, token }. */
async function loginUser(env: ReturnType<typeof makeEnv>, phrase?: string) {
  const id = await testIdentity(phrase);
  await identityPOST(event(env, { method: 'POST', jsonBody: await signedRegister(id) }));
  const ch = await challengePOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId } }));
  const { nonce } = (await ch.json()) as { nonce: string };
  const sig = await signMessage(id, `shippie-vault-auth:v1:${nonce}`);
  const au = await authPOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId, nonce, sig } }));
  const { token } = (await au.json()) as { token: string };
  return { id, token };
}

/** Mint a namespace for a logged-in user and return the vaultDataId. */
async function mintNs(env: ReturnType<typeof makeEnv>, token: string): Promise<string> {
  const res = await namespacePOST(event(env, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }));
  const { vaultDataId } = (await res.json()) as { vaultDataId: string };
  return vaultDataId;
}

// ── Object GET ─────────────────────────────────────────────────────────────────

describe('GET /namespace/[id]/object/[slug]', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await nsObjectGET(event(env, { method: 'GET', params: { id: 'ns-1', slug: 'app' } }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when caller is not a namespace member', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const res = await nsObjectGET(event(env, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      params: { id: 'not-my-ns', slug: 'app' },
    }));
    expect(res.status).toBe(403);
  });

  it('returns 404 when no object stored yet', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const vaultDataId = await mintNs(env, token);
    const res = await nsObjectGET(event(env, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      params: { id: vaultDataId, slug: 'wayfarer' },
    }));
    expect(res.status).toBe(404);
  });
});

// ── Object PUT ─────────────────────────────────────────────────────────────────

describe('PUT /namespace/[id]/object/[slug]', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: new Uint8Array([1, 2, 3]),
      headers: { 'If-Match': '*' },
      params: { id: 'ns-1', slug: 'app' },
    }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when caller is not a namespace member', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const res = await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: new Uint8Array([1, 2, 3]),
      headers: { Authorization: `Bearer ${token}`, 'If-Match': '*' },
      params: { id: 'not-my-ns', slug: 'app' },
    }));
    expect(res.status).toBe(403);
  });

  it('stores an object and returns contentHash (owner, first write)', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const vaultDataId = await mintNs(env, token);

    const bytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const res = await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: bytes,
      headers: { Authorization: `Bearer ${token}`, 'If-Match': '*' },
      params: { id: vaultDataId, slug: 'wayfarer' },
    }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { contentHash: string };
    expect(typeof body.contentHash).toBe('string');
    expect(body.contentHash.length).toBeGreaterThan(0);
  });
});

// ── Object PUT then GET round-trip ────────────────────────────────────────────

describe('PUT then GET round-trip (owner)', () => {
  it('returns the same bytes that were stored', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const vaultDataId = await mintNs(env, token);
    const auth = { Authorization: `Bearer ${token}` };

    const bytes = new Uint8Array([10, 20, 30, 40, 50]);
    const putRes = await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: bytes,
      headers: { ...auth, 'If-Match': '*' },
      params: { id: vaultDataId, slug: 'chiwit' },
    }));
    expect(putRes.status).toBe(200);

    const getRes = await nsObjectGET(event(env, {
      method: 'GET',
      headers: auth,
      params: { id: vaultDataId, slug: 'chiwit' },
    }));
    expect(getRes.status).toBe(200);
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(bytes);
  });

  it('409 conflict on stale If-Match', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const vaultDataId = await mintNs(env, token);
    const auth = { Authorization: `Bearer ${token}` };

    const bytes1 = new Uint8Array([1, 2]);
    // First write succeeds
    await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: bytes1,
      headers: { ...auth, 'If-Match': '*' },
      params: { id: vaultDataId, slug: 'cannon' },
    }));

    // Second write with a stale hash → conflict
    const conflictRes = await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: new Uint8Array([3, 4]),
      headers: { ...auth, 'If-Match': 'stale-hash' },
      params: { id: vaultDataId, slug: 'cannon' },
    }));
    expect(conflictRes.status).toBe(409);
  });
});

// ── Factor PUT ─────────────────────────────────────────────────────────────────

describe('PUT /namespace/[id]/factor/[accountId]', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await nsFactorPUT(event(env, {
      method: 'PUT',
      jsonBody: { wrappedMk: 'abc', alg: 'aes-gcm-256-hkdf-sha256', role: 'backup' },
      params: { id: 'ns-1', accountId: 'target-acct' },
    }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when caller does not own the namespace', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const res = await nsFactorPUT(event(env, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      jsonBody: { wrappedMk: 'abc', alg: 'aes-gcm-256-hkdf-sha256', role: 'backup' },
      params: { id: 'not-my-ns', accountId: 'target-acct' },
    }));
    expect(res.status).toBe(403);
  });

  it('adds a factor wrap that the target can retrieve via getKeyWrap', async () => {
    const env = makeEnv();
    // Primary user mints namespace
    const { token: ownerToken } = await loginUser(env);
    const vaultDataId = await mintNs(env, ownerToken);

    // Register a second identity (the "backup phrase" account)
    const { id: targetId } = await loginUser(
      env,
      'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong',
    );

    // Owner adds the target as a factor
    const putRes = await nsFactorPUT(event(env, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}` },
      jsonBody: { wrappedMk: 'wrapped-key-for-target', alg: 'aes-gcm-256-hkdf-sha256', role: 'backup' },
      params: { id: vaultDataId, accountId: targetId.accountId },
    }));
    expect(putRes.status).toBe(204);

    // Verify the wrap is stored and retrievable
    const wrap = env.DB.keyWraps.get(`${vaultDataId} ${targetId.accountId}`);
    expect(wrap).toBeDefined();
    expect(wrap!.wrapped_mk).toBe('wrapped-key-for-target');
    expect(wrap!.alg).toBe('aes-gcm-256-hkdf-sha256');

    // Verify ownership row is also created
    const owner = env.DB.dataOwners.get(`${vaultDataId} ${targetId.accountId}`);
    expect(owner).toBeDefined();
    expect(owner!.role).toBe('backup');
  });
});

// ── Wrap DELETE (revoke factor) ────────────────────────────────────────────────

describe('DELETE /namespace/[id]/wrap', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await nsWrapDELETE(event(env, { method: 'DELETE', params: { id: 'ns-1' } }));
    expect(res.status).toBe(401);
  });

  it('returns 204 (idempotent) when caller is not a namespace member', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    // Non-member delete is a no-op (idempotent revoke)
    const res = await nsWrapDELETE(event(env, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      params: { id: 'not-my-ns' },
    }));
    expect(res.status).toBe(204);
  });

  it('removes caller\'s wrap + owner rows but leaves objects and other factors intact', async () => {
    const env = makeEnv();

    // Primary user mints namespace + stores an object
    const { token: ownerToken, id: ownerId } = await loginUser(env);
    const vaultDataId = await mintNs(env, ownerToken);

    const bytes = new Uint8Array([99, 88, 77]);
    await nsObjectPUT(event(env, {
      method: 'PUT',
      bodyBytes: bytes,
      headers: { Authorization: `Bearer ${ownerToken}`, 'If-Match': '*' },
      params: { id: vaultDataId, slug: 'vault-test' },
    }));

    // Register a backup factor and add it
    const { token: backupToken, id: backupId } = await loginUser(
      env,
      'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong',
    );

    await nsFactorPUT(event(env, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}` },
      jsonBody: { wrappedMk: 'backup-wrapped-key', alg: 'aes-gcm-256-hkdf-sha256', role: 'backup' },
      params: { id: vaultDataId, accountId: backupId.accountId },
    }));

    // Verify backup factor exists
    expect(env.DB.dataOwners.has(`${vaultDataId} ${backupId.accountId}`)).toBe(true);
    expect(env.DB.keyWraps.has(`${vaultDataId} ${backupId.accountId}`)).toBe(true);

    // Backup factor revokes itself
    const delRes = await nsWrapDELETE(event(env, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${backupToken}` },
      params: { id: vaultDataId },
    }));
    expect(delRes.status).toBe(204);

    // Backup factor rows are gone
    expect(env.DB.dataOwners.has(`${vaultDataId} ${backupId.accountId}`)).toBe(false);
    expect(env.DB.keyWraps.has(`${vaultDataId} ${backupId.accountId}`)).toBe(false);

    // Owner's rows are still there
    expect(env.DB.dataOwners.has(`${vaultDataId} ${ownerId.accountId}`)).toBe(true);

    // R2 objects are NOT deleted
    expect(env.DOCUMENTS.store.has(`vault/${vaultDataId}/vault-test`)).toBe(true);

    // Owner can still retrieve the object
    const getRes = await nsObjectGET(event(env, {
      method: 'GET',
      headers: { Authorization: `Bearer ${ownerToken}` },
      params: { id: vaultDataId, slug: 'vault-test' },
    }));
    expect(getRes.status).toBe(200);
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(bytes);
  });
});
