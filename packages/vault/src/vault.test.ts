import { describe, expect, it } from 'bun:test';
import { Vault } from './vault';
import { memoryStorage } from './identity-store';

// -------------------------------------------------------------------------
// Task 5 – Vault.proveToShell
// These tests are written FIRST (TDD). They will fail until the method is
// implemented in vault.ts.
// -------------------------------------------------------------------------

describe('Vault.proveToShell', () => {
  it('runs register → challenge → auth and returns ok + userId + isAnonymous', async () => {
    // Fake that handles all three shell-auth endpoints
    let registeredPubkey = '';
    let issuedNonce = '';
    let capturedAuthBody: Record<string, string> | null = null;

    const shellFetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      // Register (vault identity — idempotent; phrase flow needs this first)
      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') {
        const body = JSON.parse(init?.body as string) as { signingPubkey: string };
        registeredPubkey = body.signingPubkey;
        return j({ accountId: 'acct-test' });
      }
      // Phrase challenge
      if (path.endsWith('/__shippie/auth/phrase/challenge') && method === 'POST') {
        issuedNonce = 'test-nonce-123';
        return j({ nonce: issuedNonce });
      }
      // Phrase auth
      if (path.endsWith('/__shippie/auth/phrase') && method === 'POST') {
        capturedAuthBody = JSON.parse(init?.body as string) as Record<string, string>;
        return j({ ok: true, userId: 'user-abc-123', isAnonymous: true });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: shellFetch, storage: memoryStorage() });
    const result = await vault.proveToShell({ fetchImpl: shellFetch });

    expect(result.ok).toBe(true);
    expect(result.userId).toBe('user-abc-123');
    expect(result.isAnonymous).toBe(true);

    // The registered pubkey must match what was sent to phrase/challenge and phrase auth
    expect(registeredPubkey).not.toBe('');
    expect(capturedAuthBody).not.toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const body = capturedAuthBody as unknown as Record<string, string | undefined>;
    expect(body['signingPubkey']).toBe(registeredPubkey);
    expect(body['nonce']).toBe(issuedNonce);
    // sig and registerSig must be non-empty strings
    expect(typeof body['sig']).toBe('string');
    expect((body['sig'] ?? '').length).toBeGreaterThan(0);
    expect(typeof body['registerSig']).toBe('string');
    expect((body['registerSig'] ?? '').length).toBeGreaterThan(0);
    // They must be different (auth sig vs register self-sig)
    expect(body['sig']).not.toBe(body['registerSig']);
  });

  it('carries credentials: include on challenge and auth POSTs so the Set-Cookie is stored', async () => {
    const credentialsSeen: string[] = [];

    const shellFetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      if (init?.credentials) credentialsSeen.push(`${path}:${init.credentials}`);

      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') return j({ accountId: 'a' });
      if (path.endsWith('/__shippie/auth/phrase/challenge') && method === 'POST') return j({ nonce: 'n1' });
      if (path.endsWith('/__shippie/auth/phrase') && method === 'POST')
        return j({ ok: true, userId: 'u1', isAnonymous: true });
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: shellFetch, storage: memoryStorage() });
    await vault.proveToShell({ fetchImpl: shellFetch });

    // Both the challenge and auth POSTs should carry credentials: 'include'
    expect(credentialsSeen.some((s) => s.includes('phrase/challenge') && s.includes('include'))).toBe(true);
    expect(credentialsSeen.some((s) => s.includes('/__shippie/auth/phrase') && s.includes('include'))).toBe(true);
  });

  it('returns the server JSON directly (passes through ok/userId/isAnonymous)', async () => {
    const shellFetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') return j({ accountId: 'a' });
      if (path.endsWith('/__shippie/auth/phrase/challenge') && method === 'POST') return j({ nonce: 'n42' });
      if (path.endsWith('/__shippie/auth/phrase') && method === 'POST')
        return j({ ok: true, userId: 'real-user-id', isAnonymous: false });
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: shellFetch, storage: memoryStorage() });
    const result = await vault.proveToShell({ fetchImpl: shellFetch });

    expect(result).toEqual({ ok: true, userId: 'real-user-id', isAnonymous: false });
  });

  it('throws when the phrase challenge fails (non-200)', async () => {
    const errorFetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') return j({ accountId: 'a' });
      // Challenge returns 503
      return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: errorFetch, storage: memoryStorage() });
    await expect(vault.proveToShell({ fetchImpl: errorFetch })).rejects.toThrow('phrase challenge failed: 503');
  });

  it('throws when the phrase auth step fails (non-200)', async () => {
    const errorFetch = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') return j({ accountId: 'a' });
      if (path.endsWith('/__shippie/auth/phrase/challenge') && method === 'POST') return j({ nonce: 'n1' });
      // Auth returns 401
      return new Response(JSON.stringify({ error: 'bad-signature' }), { status: 401 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: errorFetch, storage: memoryStorage() });
    await expect(vault.proveToShell({ fetchImpl: errorFetch })).rejects.toThrow('phrase auth failed: 401');
  });

  it('uses baseUrl prefix for all requests', async () => {
    const seenUrls: string[] = [];

    const shellFetch = (async (url: string, init?: RequestInit) => {
      seenUrls.push(String(url));
      const path = new URL(String(url), 'http://x').pathname;
      const method = init?.method ?? 'GET';
      const j = (o: unknown) =>
        new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

      if (path.endsWith('/__shippie/vault/identity') && method === 'POST') return j({ accountId: 'a' });
      if (path.endsWith('/__shippie/auth/phrase/challenge') && method === 'POST') return j({ nonce: 'n1' });
      if (path.endsWith('/__shippie/auth/phrase') && method === 'POST')
        return j({ ok: true, userId: 'u', isAnonymous: true });
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const { vault } = await Vault.create({ fetchImpl: shellFetch, storage: memoryStorage() });
    await vault.proveToShell({ baseUrl: 'https://app.example.com', fetchImpl: shellFetch });

    expect(seenUrls.some((u) => u.startsWith('https://app.example.com'))).toBe(true);
  });
});

function toAb(b: Uint8Array): ArrayBuffer {
  const a = new ArrayBuffer(b.byteLength);
  new Uint8Array(a).set(b);
  return a;
}
function j(o: unknown): Response {
  return new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
}

/**
 * Minimal fake of the vault server (handles both legacy v2 and v3 namespace paths).
 * Tracks tokens → accountId so namespace minting is per-identity.
 */
function fakeFetch(): typeof fetch {
  // legacy v2 objects (account-keyed internally but stored by slug for simplicity)
  const objects = new Map<string, { bytes: Uint8Array; hash: string }>();
  // namespace-keyed objects: key = `${vaultDataId}/${appSlug}`
  const nsObjects = new Map<string, { bytes: Uint8Array; hash: string }>();
  // wraps: key = `${vaultDataId}:${accountId}`
  const wraps = new Map<string, { wrappedMk: string; alg: string }>();
  // namespaces: accountId → vaultDataId
  const namespaces = new Map<string, string>();
  // tokens → accountId (track per-identity tokens)
  const tokenToAccount = new Map<string, string>();
  // pending challenge accountId (set at /challenge, read at /auth)
  let pendingChallengeAccountId = '';
  let seq = 0;

  async function hash(b: Uint8Array): Promise<string> {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', toAb(b)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }

  return (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;

    // Identity registration — return accountId based on the signingPubkey
    if (path.endsWith('/identity') && method === 'POST') {
      const body = JSON.parse(init?.body as string) as { signingPubkey?: string };
      const accountId = body.signingPubkey ? `acct-${body.signingPubkey.slice(0, 8)}` : `acct-${++seq}`;
      return j({ accountId });
    }

    // Challenge — store the accountId for the upcoming auth
    if (path.endsWith('/challenge')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      pendingChallengeAccountId = body.accountId ?? `acct-${seq}`;
      return j({ nonce: `n${++seq}` });
    }

    // Auth — mint token keyed to the pending accountId
    if (path.endsWith('/auth')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      const accountId = body.accountId ?? pendingChallengeAccountId;
      const t = `t${++seq}-${accountId}`;
      tokenToAccount.set(t, accountId);
      return j({ token: t });
    }

    const tok = h.Authorization?.replace('Bearer ', '');
    const callerAccount = tok ? tokenToAccount.get(tok) : undefined;
    if (!callerAccount) return new Response(null, { status: 401 });

    // Namespace mint (POST /namespace) — per-account
    if (path.endsWith('/namespace') && method === 'POST') {
      const existing = namespaces.get(callerAccount);
      if (existing) return j({ vaultDataId: existing });
      const vaultDataId = `ns-${callerAccount}-${++seq}`;
      namespaces.set(callerAccount, vaultDataId);
      return j({ vaultDataId });
    }

    // Namespace wrap GET (GET /namespace/wrap, x-vault-data-id header)
    if (path.endsWith('/namespace/wrap') && method === 'GET') {
      const vaultDataId = h['x-vault-data-id'] ?? '';
      const wrap = wraps.get(`${vaultDataId}:${callerAccount}`);
      if (!wrap) return new Response(null, { status: 204 });
      return j(wrap);
    }

    // Namespace wrap PUT (PUT /namespace/wrap)
    if (path.endsWith('/namespace/wrap') && method === 'PUT') {
      const body = JSON.parse(init?.body as string) as { vaultDataId: string; wrappedMk: string; alg: string };
      wraps.set(`${body.vaultDataId}:${callerAccount}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return j({ ok: true });
    }

    // Namespace-keyed object paths: /namespace/<vaultDataId>/object/<slug>
    const nsObjMatch = path.match(/\/namespace\/([^/]+)\/object\/([^/]+)$/);
    if (nsObjMatch) {
      const [, vaultDataId, appSlug] = nsObjMatch;
      const key = `${vaultDataId}/${appSlug}`;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        const hh = await hash(bytes);
        nsObjects.set(key, { bytes, hash: hh });
        return j({ contentHash: hh });
      }
      if (method === 'GET') {
        const o = nsObjects.get(key);
        return o ? new Response(toAb(o.bytes)) : new Response(null, { status: 204 });
      }
    }

    // Legacy v2 object paths
    if (path.includes('/object/') && !path.includes('/namespace/')) {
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
      return j({ objects: [...objects.entries()].map(([app_slug, o]) => ({ app_slug, size: o.bytes.length, content_hash: o.hash, updated_at: 'now' })) });
    }
    if (path.endsWith('/identity') && method === 'DELETE') {
      objects.clear();
      nsObjects.clear();
      wraps.clear();
      namespaces.clear();
      return j({ ok: true });
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
}

function fakeStore(initial: string) {
  let data: Uint8Array = new TextEncoder().encode(initial);
  return {
    snapshot: async () => data,
    restore: async (b: Uint8Array) => {
      data = b;
    },
    read: () => new TextDecoder().decode(data),
  };
}

describe('Vault facade', () => {
  it('create → backup → restore on a fresh device round-trips', async () => {
    const fetchImpl = fakeFetch();
    const { vault, mnemonic } = await Vault.create({ fetchImpl, storage: memoryStorage() });
    await vault.backup('wayfarer', fakeStore('{"trip":"tokyo"}'));

    const vault2 = await Vault.restore(mnemonic, { fetchImpl, storage: memoryStorage() });
    const store2 = fakeStore('');
    expect(await vault2.restoreApp('wayfarer', store2)).toBe(true);
    expect(store2.read()).toBe('{"trip":"tokyo"}');
  });

  it("a different identity can't see another's data (namespace isolation)", async () => {
    const fetchImpl = fakeFetch();
    const { vault } = await Vault.create({ fetchImpl, storage: memoryStorage() });
    await vault.backup('wayfarer', fakeStore('secret'));
    // A different identity has its own namespace — no access to the first's namespace
    const other = await Vault.create({ fetchImpl, storage: memoryStorage() });
    // v3: other identity's namespace has no data → restoreApp returns false (not throws)
    expect(await other.vault.restoreApp('wayfarer', fakeStore(''))).toBe(false);
  });

  it('status reflects backup state', async () => {
    const fetchImpl = fakeFetch();
    const { vault } = await Vault.create({ fetchImpl, storage: memoryStorage() });
    expect((await vault.status('wayfarer')).backedUp).toBe(false);
    await vault.backup('wayfarer', fakeStore('x'));
    expect((await vault.status('wayfarer')).backedUp).toBe(true);
  });

  it('resume is null without setup, present after', async () => {
    const storage = memoryStorage();
    const fetchImpl = fakeFetch();
    expect(await Vault.resume({ fetchImpl, storage })).toBeNull();
    await Vault.create({ fetchImpl, storage });
    expect(await Vault.resume({ fetchImpl, storage })).not.toBeNull();
  });

  it('rejects an invalid recovery phrase', async () => {
    await expect(Vault.restore('not a real phrase at all nope nope nope')).rejects.toThrow();
  });
});
