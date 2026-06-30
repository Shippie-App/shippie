import { describe, expect, it } from 'bun:test';
import { VaultTransport } from './transport';
import { deriveIdentity } from './keys';
import { mnemonicToSeed } from './mnemonic';
import { b64url } from './crypto-utils';

function toAb(b: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
}
function jres(obj: unknown): Response {
  return new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } });
}

/** A minimal in-memory fake of the /__shippie/vault contract. */
function makeFakeServer() {
  const objects = new Map<string, { bytes: Uint8Array; hash: string }>();
  const tokens = new Set<string>();
  const calls: string[] = [];
  let tokenSeq = 0;
  let force401Once = false;

  async function hash(bytes: Uint8Array): Promise<string> {
    return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', toAb(bytes))));
  }

  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path}`);
    const headers = (init?.headers ?? {}) as Record<string, string>;

    if (path.endsWith('/identity') && method === 'POST') return jres({ accountId: 'acct' });
    if (path.endsWith('/challenge')) return jres({ nonce: `nonce-${calls.length}` });
    if (path.endsWith('/auth')) {
      const t = `tok-${++tokenSeq}`;
      tokens.add(t);
      return jres({ token: t });
    }

    if (force401Once) {
      force401Once = false;
      return new Response(null, { status: 401 });
    }
    const token = headers.Authorization?.replace('Bearer ', '');
    if (!token || !tokens.has(token)) return new Response(null, { status: 401 });

    if (path.includes('/object/')) {
      const slug = path.split('/object/')[1]!;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        const ifMatch = headers['If-Match'];
        const existing = objects.get(slug);
        if (ifMatch !== '*' && existing && ifMatch !== existing.hash) return new Response('{}', { status: 409 });
        if (!existing && ifMatch !== '*') return new Response('{}', { status: 409 });
        const h = await hash(bytes);
        objects.set(slug, { bytes, hash: h });
        return jres({ contentHash: h });
      }
      if (method === 'GET') {
        const o = objects.get(slug);
        return o ? new Response(toAb(o.bytes)) : new Response(null, { status: 204 });
      }
      if (method === 'DELETE') {
        objects.delete(slug);
        return jres({ ok: true });
      }
    }
    if (path.endsWith('/objects')) {
      return jres({
        objects: [...objects.entries()].map(([app_slug, o]) => ({ app_slug, size: o.bytes.length, content_hash: o.hash, updated_at: 'now' })),
      });
    }
    if (path.endsWith('/identity') && method === 'DELETE') {
      objects.clear();
      tokens.clear();
      return jres({ ok: true });
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;

  return { fetchImpl, calls, objects, trigger401: () => { force401Once = true; } };
}

async function transport(fetchImpl: typeof fetch) {
  const identity = await deriveIdentity(mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'));
  return new VaultTransport({ fetchImpl, identity });
}

describe('VaultTransport', () => {
  it('ensureSession registers + challenges + auths once', async () => {
    const srv = makeFakeServer();
    const t = await transport(srv.fetchImpl);
    await t.ensureSession();
    expect(srv.calls.filter((c) => c.includes('/identity'))).toHaveLength(1);
    expect(srv.calls.filter((c) => c.includes('/challenge'))).toHaveLength(1);
    expect(srv.calls.filter((c) => c.includes('/auth'))).toHaveLength(1);
  });

  it('put then get round-trips', async () => {
    const srv = makeFakeServer();
    const t = await transport(srv.fetchImpl);
    const bytes = new Uint8Array([5, 6, 7]);
    const put = await t.put('wayfarer', bytes, '*');
    expect('contentHash' in put).toBe(true);
    expect(await t.get('wayfarer')).toEqual(bytes);
  });

  it('surfaces a 409 conflict', async () => {
    const srv = makeFakeServer();
    const t = await transport(srv.fetchImpl);
    await t.put('w', new Uint8Array([1]), '*');
    expect(await t.put('w', new Uint8Array([2]), 'stale')).toEqual({ conflict: true });
  });

  it('re-auths + retries once on a 401', async () => {
    const srv = makeFakeServer();
    const t = await transport(srv.fetchImpl);
    await t.put('w', new Uint8Array([1]), '*'); // first session
    srv.trigger401(); // next authed call gets a one-shot 401
    const got = await t.get('w');
    expect(got).toEqual(new Uint8Array([1]));
    // two auth flows total (initial + after 401)
    expect(srv.calls.filter((c) => c.includes('/auth')).length).toBeGreaterThan(1);
  });

  it('get returns null when absent', async () => {
    const srv = makeFakeServer();
    const t = await transport(srv.fetchImpl);
    expect(await t.get('nope')).toBeNull();
  });
});
