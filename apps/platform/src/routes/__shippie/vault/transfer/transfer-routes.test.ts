import { describe, expect, it } from 'vitest';
import { POST } from './+server';
import { GET } from './[id]/+server';
import { FakeVaultDb, FakeKv } from '../../../../lib/server/vault/test-helpers';

function makeEnv() {
  return { DB: new FakeVaultDb() as any, DOCUMENTS: {} as any, CACHE: new FakeKv(), AUTH_SECRET: 'test-secret' };
}

function event(env: ReturnType<typeof makeEnv>, opts: {
  method: string;
  jsonBody?: unknown;
  params?: Record<string, string>;
}): any {
  const headers = new Headers();
  let body: BodyInit | undefined;
  if (opts.jsonBody !== undefined) {
    body = JSON.stringify(opts.jsonBody);
    headers.set('content-type', 'application/json');
  }
  const request = new Request('http://localhost/__shippie/vault/transfer', {
    method: opts.method,
    body,
    headers,
  });
  return {
    platform: { env },
    request,
    params: opts.params ?? {},
    getClientAddress: () => '1.2.3.4',
  };
}

describe('transfer routes (black-box flow)', () => {
  it('POST returns a transferId, GET retrieves the envelope', async () => {
    const env = makeEnv();
    const envelope = { v: 1, iv: 'base64ivdata', ct: 'base64ciphertext' };

    const postRes = await POST(event(env, { method: 'POST', jsonBody: { envelope } }));
    expect(postRes.status).toBe(200);
    const { transferId } = (await postRes.json()) as { transferId: string };
    expect(transferId).toMatch(/^[0-9a-f]{24}$/);

    const getRes = await GET(event(env, { method: 'GET', params: { id: transferId } }));
    expect(getRes.status).toBe(200);
    const { envelope: got } = (await getRes.json()) as { envelope: typeof envelope };
    expect(got).toEqual(envelope);
  });

  it('GET the same id a second time returns 404 (one-time)', async () => {
    const env = makeEnv();
    const envelope = { v: 1, iv: 'iv', ct: 'ct' };

    const postRes = await POST(event(env, { method: 'POST', jsonBody: { envelope } }));
    const { transferId } = (await postRes.json()) as { transferId: string };

    await GET(event(env, { method: 'GET', params: { id: transferId } })); // first consume
    const second = await GET(event(env, { method: 'GET', params: { id: transferId } }));
    expect(second.status).toBe(404);
    const { error } = (await second.json()) as { error: string };
    expect(error).toBe('gone');
  });

  it('GET an unknown id returns 404 with gone', async () => {
    const env = makeEnv();
    const res = await GET(event(env, { method: 'GET', params: { id: 'deadbeefdeadbeefdeadbeef' } }));
    expect(res.status).toBe(404);
    const { error } = (await res.json()) as { error: string };
    expect(error).toBe('gone');
  });

  it('POST with malformed envelope returns 400', async () => {
    const env = makeEnv();
    const res = await POST(event(env, { method: 'POST', jsonBody: { envelope: { v: 2, iv: '', ct: '' } } }));
    expect(res.status).toBe(400);
  });

  it('POST with missing envelope returns 400', async () => {
    const env = makeEnv();
    const res = await POST(event(env, { method: 'POST', jsonBody: {} }));
    expect(res.status).toBe(400);
  });

  it('POST without bindings returns 503', async () => {
    const env = { DB: {} as any, DOCUMENTS: {} as any, CACHE: undefined as any, AUTH_SECRET: 'x' };
    const envelope = { v: 1, iv: 'iv', ct: 'ct' };
    const req = new Request('http://localhost/__shippie/vault/transfer', {
      method: 'POST',
      body: JSON.stringify({ envelope }),
      headers: { 'content-type': 'application/json' },
    });
    const e: any = { platform: { env }, request: req, params: {}, getClientAddress: () => '1.2.3.4' };
    const res = await POST(e);
    expect(res.status).toBe(503);
  });
});
