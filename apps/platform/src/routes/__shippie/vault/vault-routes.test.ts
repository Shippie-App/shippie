import { describe, expect, it } from 'vitest';
import { POST as identityPOST, DELETE as identityDELETE } from './identity/+server';
import { POST as challengePOST } from './challenge/+server';
import { POST as authPOST } from './auth/+server';
import { PUT as objectPUT, GET as objectGET } from './object/[slug]/+server';
import { GET as objectsGET } from './objects/+server';
import { FakeVaultDb, FakeR2, FakeKv, testIdentity, signedRegister, signMessage } from '../../../lib/server/vault/test-helpers';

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
  const request = new Request('http://localhost/__shippie/vault', { method: opts.method, body, headers });
  return { platform: { env }, request, params: opts.params ?? {}, getClientAddress: () => '1.2.3.4' };
}

describe('vault routes (black-box flow)', () => {
  it('register → challenge → auth → PUT → GET → list, then DELETE identity erases', async () => {
    const env = makeEnv();
    const id = await testIdentity();

    const reg = await identityPOST(event(env, { method: 'POST', jsonBody: await signedRegister(id) }));
    expect(reg.status).toBe(200);
    expect(((await reg.json()) as { accountId: string }).accountId).toBe(id.accountId);

    const ch = await challengePOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId } }));
    const { nonce } = (await ch.json()) as { nonce: string };

    const sig = await signMessage(id, `shippie-vault-auth:v1:${nonce}`);
    const au = await authPOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId, nonce, sig } }));
    const { token } = (await au.json()) as { token: string };
    expect(token).toBeDefined();

    const bytes = new Uint8Array([9, 8, 7, 6]);
    const auth = { Authorization: `Bearer ${token}` };
    const put = await objectPUT(event(env, { method: 'PUT', bodyBytes: bytes, headers: { ...auth, 'If-Match': '*' }, params: { slug: 'wayfarer' } }));
    expect(put.status).toBe(200);

    const get = await objectGET(event(env, { method: 'GET', headers: auth, params: { slug: 'wayfarer' } }));
    expect(get.status).toBe(200);
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes);

    const list = await objectsGET(event(env, { method: 'GET', headers: auth }));
    expect(((await list.json()) as { objects: unknown[] }).objects).toHaveLength(1);

    const del = await identityDELETE(event(env, { method: 'DELETE', headers: auth }));
    expect(del.status).toBe(200);
    expect(env.DB.identities.size).toBe(0);
    expect(env.DOCUMENTS.store.size).toBe(0);
  });

  it('an unauthenticated PUT is 401', async () => {
    const env = makeEnv();
    const put = await objectPUT(event(env, { method: 'PUT', bodyBytes: new Uint8Array([1]), headers: { 'If-Match': '*' }, params: { slug: 'w' } }));
    expect(put.status).toBe(401);
  });

  it('a stale If-Match returns 409', async () => {
    const env = makeEnv();
    const id = await testIdentity();
    await identityPOST(event(env, { method: 'POST', jsonBody: await signedRegister(id) }));
    const ch = await challengePOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId } }));
    const { nonce } = (await ch.json()) as { nonce: string };
    const au = await authPOST(event(env, { method: 'POST', jsonBody: { accountId: id.accountId, nonce, sig: await signMessage(id, `shippie-vault-auth:v1:${nonce}`) } }));
    const { token } = (await au.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}` };
    await objectPUT(event(env, { method: 'PUT', bodyBytes: new Uint8Array([1]), headers: { ...auth, 'If-Match': '*' }, params: { slug: 'w' } }));
    const stale = await objectPUT(event(env, { method: 'PUT', bodyBytes: new Uint8Array([2]), headers: { ...auth, 'If-Match': 'wrong' }, params: { slug: 'w' } }));
    expect(stale.status).toBe(409);
  });
});
