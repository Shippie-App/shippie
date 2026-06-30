import { describe, it, expect } from 'bun:test';
import { Vault } from './vault';
import { memoryStorage } from './identity-store';
import type { TransferEnvelope } from './transfer';

function j(o: unknown): Response {
  return new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
}

function toAb(b: Uint8Array): ArrayBuffer {
  const a = new ArrayBuffer(b.byteLength);
  new Uint8Array(a).set(b);
  return a;
}

/** Fake fetch that handles vault auth + object store + transfer endpoints. */
function fakeFetch(): typeof fetch {
  const objects = new Map<string, { bytes: Uint8Array; hash: string }>();
  const tokens = new Set<string>();
  const transfers = new Map<string, TransferEnvelope>();
  let seq = 0;

  async function hash(b: Uint8Array): Promise<string> {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', toAb(b)))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');
  }

  return (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;

    // Auth endpoints (no bearer required)
    if (path.endsWith('/identity') && method === 'POST') return j({ accountId: 'a' });
    if (path.endsWith('/challenge')) return j({ nonce: `n${++seq}` });
    if (path.endsWith('/auth')) {
      const t = `t${++seq}`;
      tokens.add(t);
      return j({ token: t });
    }

    // Transfer endpoints (no auth required — unauthenticated deposit/fetch)
    if (path.endsWith('/transfer') && method === 'POST') {
      const body = (await new Response(init?.body).json()) as { envelope: TransferEnvelope };
      const transferId = `xfr-${++seq}`;
      transfers.set(transferId, body.envelope);
      return j({ transferId });
    }
    const transferMatch = path.match(/\/transfer\/([^/]+)$/);
    if (transferMatch && method === 'GET') {
      const transferId = decodeURIComponent(transferMatch[1]!);
      const envelope = transfers.get(transferId);
      if (!envelope) return new Response(null, { status: 404 });
      return j({ envelope });
    }

    // Authenticated object endpoints
    const tok = h.Authorization?.replace('Bearer ', '');
    if (!tok || !tokens.has(tok)) return new Response(null, { status: 401 });

    if (path.includes('/object/')) {
      const slug = path.split('/object/')[1]!;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        const hh = await hash(bytes);
        objects.set(slug, { bytes, hash: hh });
        return j({ contentHash: hh });
      }
      if (method === 'GET') {
        const o = objects.get(slug);
        return o ? new Response(toAb(o.bytes)) : new Response(null, { status: 204 });
      }
    }
    if (path.endsWith('/objects')) {
      return j({
        objects: [...objects.entries()].map(([app_slug, o]) => ({
          app_slug,
          size: o.bytes.length,
          content_hash: o.hash,
          updated_at: 'now',
        })),
      });
    }
    if (path.endsWith('/identity') && method === 'DELETE') {
      objects.clear();
      return j({ ok: true });
    }

    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
}

describe('Vault transfer flow', () => {
  it('createTransfer + redeemTransfer restores the same accountId', async () => {
    const fetchImpl = fakeFetch();

    // Create vault on device A
    const { vault } = await Vault.create({ fetchImpl, storage: memoryStorage() });
    const originalAccountId = vault.accountId;

    // Create a transfer link
    const { transferId, url } = await vault.createTransfer({ origin: 'https://shippie.app' });

    // URL must match expected shape
    expect(url).toMatch(/^https:\/\/shippie\.app\/v\/.+#k=.+/);

    // Parse key from URL fragment
    const hashIndex = url.indexOf('#k=');
    const keyB64 = url.slice(hashIndex + 3);

    // Redeem on device B (fresh storage, same fetchImpl to reach same server)
    const vaultB = await Vault.redeemTransfer(transferId, keyB64, {
      fetchImpl,
      storage: memoryStorage(),
    });

    expect(vaultB.accountId).toBe(originalAccountId);
  });

  it('redeemTransfer throws when transfer id is unknown', async () => {
    const fetchImpl = fakeFetch();
    await expect(
      Vault.redeemTransfer('no-such-id', 'deadbeef', { fetchImpl, storage: memoryStorage() }),
    ).rejects.toThrow('transfer expired or already used');
  });
});
