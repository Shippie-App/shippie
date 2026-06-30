/**
 * Namespace route tests: POST /namespace (mint), GET/PUT /namespace/wrap (key-wrap).
 * Tests the full HTTP surface gating, not the namespace.ts logic (covered in namespace.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { POST as namespacePOST } from './+server';
import { GET as wrapGET, PUT as wrapPUT } from './wrap/+server';
import { FakeVaultDb, FakeR2, FakeKv, testIdentity, signedRegister, signMessage } from '../../../../lib/server/vault/test-helpers';
import { POST as identityPOST } from '../identity/+server';
import { POST as challengePOST } from '../challenge/+server';
import { POST as authPOST } from '../auth/+server';

function makeEnv() {
  return { DB: new FakeVaultDb(), DOCUMENTS: new FakeR2(), CACHE: new FakeKv(), AUTH_SECRET: 'test-secret' };
}

function event(env: ReturnType<typeof makeEnv>, opts: { method: string; jsonBody?: unknown; headers?: Record<string, string> }): any {
  const headers = new Headers(opts.headers ?? {});
  let body: BodyInit | undefined;
  if (opts.jsonBody !== undefined) {
    body = JSON.stringify(opts.jsonBody);
    headers.set('content-type', 'application/json');
  }
  const request = new Request('http://localhost/__shippie/vault/namespace', { method: opts.method, body, headers });
  return { platform: { env }, request, params: {}, getClientAddress: () => '1.2.3.4' };
}

async function loginUser(env: ReturnType<typeof makeEnv>) {
  const id = await testIdentity();
  await identityPOST(event(env, { method: 'POST', jsonBody: await signedRegister(id) }));
  const ch = await challengePOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId } }));
  const { nonce } = (await ch.json()) as { nonce: string };
  const sig = await signMessage(id, `shippie-vault-auth:v1:${nonce}`);
  const au = await authPOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId, nonce, sig } }));
  const { token } = (await au.json()) as { token: string };
  return { id, token };
}

describe('POST /namespace — mint namespace', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await namespacePOST(event(env, { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('returns a vaultDataId for an authenticated caller', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const res = await namespacePOST(event(env, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { vaultDataId: string };
    expect(typeof body.vaultDataId).toBe('string');
    expect(body.vaultDataId.length).toBeGreaterThan(0);
  });

  it('is idempotent — returns same vaultDataId on repeated calls', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const auth = { Authorization: `Bearer ${token}` };
    const r1 = await namespacePOST(event(env, { method: 'POST', headers: auth }));
    const r2 = await namespacePOST(event(env, { method: 'POST', headers: auth }));
    const id1 = ((await r1.json()) as { vaultDataId: string }).vaultDataId;
    const id2 = ((await r2.json()) as { vaultDataId: string }).vaultDataId;
    expect(id1).toBe(id2);
  });
});

describe('PUT /namespace/wrap — store wrapped key', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await wrapPUT(event(env, { method: 'PUT', jsonBody: { vaultDataId: 'ns-test', wrappedMk: 'abc', alg: 'x' } }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when account is not an owner of the namespace', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    // Use a namespace that was never minted for this account
    const res = await wrapPUT(event(env, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      jsonBody: { vaultDataId: 'ns-not-owned', wrappedMk: 'abc', alg: 'aes-gcm-256-hkdf-sha256' },
    }));
    expect(res.status).toBe(403);
  });

  it('stores a wrapped key for an owned namespace', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const auth = { Authorization: `Bearer ${token}` };
    // First mint the namespace
    const nsRes = await namespacePOST(event(env, { method: 'POST', headers: auth }));
    const { vaultDataId } = (await nsRes.json()) as { vaultDataId: string };

    const putRes = await wrapPUT(event(env, {
      method: 'PUT',
      headers: auth,
      jsonBody: { vaultDataId, wrappedMk: 'wrapped-bytes-b64', alg: 'aes-gcm-256-hkdf-sha256' },
    }));
    expect(putRes.status).toBe(200);
  });
});

describe('GET /namespace/wrap — retrieve wrapped key', () => {
  it('returns 401 when unauthenticated', async () => {
    const env = makeEnv();
    const res = await wrapGET(event(env, { method: 'GET', jsonBody: undefined, headers: { 'x-vault-data-id': 'ns-test' } }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when account is not an owner of the namespace', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const res = await wrapGET(event(env, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, 'x-vault-data-id': 'ns-not-owned' },
    }));
    expect(res.status).toBe(403);
  });

  it('returns 204 when no wrap stored yet', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const auth = { Authorization: `Bearer ${token}` };
    const nsRes = await namespacePOST(event(env, { method: 'POST', headers: auth }));
    const { vaultDataId } = (await nsRes.json()) as { vaultDataId: string };
    const res = await wrapGET(event(env, { method: 'GET', headers: { ...auth, 'x-vault-data-id': vaultDataId } }));
    expect(res.status).toBe(204);
  });

  it('put then get round-trips the wrapped key', async () => {
    const env = makeEnv();
    const { token } = await loginUser(env);
    const auth = { Authorization: `Bearer ${token}` };
    const nsRes = await namespacePOST(event(env, { method: 'POST', headers: auth }));
    const { vaultDataId } = (await nsRes.json()) as { vaultDataId: string };

    await wrapPUT(event(env, {
      method: 'PUT',
      headers: auth,
      jsonBody: { vaultDataId, wrappedMk: 'my-wrapped-key', alg: 'aes-gcm-256-hkdf-sha256' },
    }));

    const getRes = await wrapGET(event(env, { method: 'GET', headers: { ...auth, 'x-vault-data-id': vaultDataId } }));
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as { wrappedMk: string; alg: string };
    expect(body.wrappedMk).toBe('my-wrapped-key');
    expect(body.alg).toBe('aes-gcm-256-hkdf-sha256');
  });
});
