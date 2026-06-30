/**
 * Task 4 — Multifactor vault tests: ensureMasterKey, addFactor, recoverWith,
 * backup→restoreApp v3 round-trip, v2 fallback, rotatePrimary.
 *
 * Uses an in-memory fake server that simulates the namespace + wrap + object APIs.
 * The server tracks per-account state so different identities remain isolated.
 *
 * NOTE: addFactor / rotatePrimary depend on the addFactorWrap + deleteFactorWrap
 * server routes which are NOT yet implemented by Task 3. Those tests use an
 * extended fake that handles the missing routes locally (simulating the future API).
 */

import { describe, expect, it } from 'bun:test';
import { Vault } from './vault';
import { memoryStorage } from './identity-store';

// ── Test phrases ─────────────────────────────────────────────────────────────

const PRIMARY_PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BACKUP_PHRASE =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';
const NEW_PRIMARY_PHRASE =
  'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong';

// ── Helpers ───────────────────────────────────────────────────────────────────

function toAb(b: Uint8Array): ArrayBuffer {
  const a = new ArrayBuffer(b.byteLength);
  new Uint8Array(a).set(b);
  return a;
}

function jres(o: unknown): Response {
  return new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
}

function fakeStore(initial: string) {
  let data: Uint8Array = new TextEncoder().encode(initial);
  return {
    snapshot: async () => data,
    restore: async (b: Uint8Array) => { data = b; },
    read: () => new TextDecoder().decode(data),
  };
}

// ── In-memory fake server ────────────────────────────────────────────────────

/**
 * Full-featured fake server for multifactor tests.
 *
 * Extends the basic fakeFetch with:
 *   - Per-account namespace isolation
 *   - addFactorWrap endpoint: PUT /namespace/<nsId>/factor/<targetAccountId>
 *   - deleteFactorWrap endpoint: DELETE /namespace/<nsId>/wrap
 *   - getKeyWrap can retrieve wraps stored by addFactorWrap (cross-account)
 */
function makeMultifactorServer() {
  // Keyed objects: `${vaultDataId}/${appSlug}`
  const nsObjects = new Map<string, { bytes: Uint8Array; hash: string }>();
  // Legacy v2 objects: appSlug → {bytes, hash}
  const legacyObjects = new Map<string, { bytes: Uint8Array; hash: string }>();
  // Key wraps: `${vaultDataId}:${accountId}` → { wrappedMk, alg }
  const wraps = new Map<string, { wrappedMk: string; alg: string }>();
  // Namespace owners: `${vaultDataId}:${accountId}` → role
  const owners = new Map<string, string>();
  // Namespaces: accountId → vaultDataId  (primary namespace for each account)
  const accountToNs = new Map<string, string>();
  // Token → accountId
  const tokenToAccount = new Map<string, string>();
  // Pending challenge accountId
  let pendingAccount = '';
  let seq = 0;

  async function sha256hex(b: Uint8Array): Promise<string> {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', toAb(b)))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');
  }

  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;

    // ── Identity & auth ──
    if (path.endsWith('/identity') && method === 'POST') {
      const body = JSON.parse(init?.body as string) as { signingPubkey?: string };
      const accountId = `acct-${body.signingPubkey?.slice(0, 8) ?? ++seq}`;
      return jres({ accountId });
    }
    if (path.endsWith('/challenge')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      pendingAccount = body.accountId ?? `acct-${seq}`;
      return jres({ nonce: `n${++seq}` });
    }
    if (path.endsWith('/auth')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      const accountId = body.accountId ?? pendingAccount;
      const t = `tok-${accountId}-${++seq}`;
      tokenToAccount.set(t, accountId);
      return jres({ token: t });
    }

    const tok = h.Authorization?.replace('Bearer ', '');
    const caller = tok ? tokenToAccount.get(tok) : undefined;
    if (!caller) return new Response(null, { status: 401 });

    // ── Namespace mint ──
    if (path.endsWith('/namespace') && method === 'POST') {
      const existing = accountToNs.get(caller);
      if (existing) return jres({ vaultDataId: existing });
      const vaultDataId = `ns-${caller.replace('acct-', '')}-${++seq}`;
      accountToNs.set(caller, vaultDataId);
      owners.set(`${vaultDataId}:${caller}`, 'primary');
      return jres({ vaultDataId });
    }

    // ── Key wrap GET ── (reads caller's own wrap for a namespace)
    if (path.endsWith('/namespace/wrap') && method === 'GET') {
      const vaultDataId = h['x-vault-data-id'] ?? '';
      // Check that caller is an owner of this namespace
      if (!owners.has(`${vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      const wrap = wraps.get(`${vaultDataId}:${caller}`);
      if (!wrap) return new Response(null, { status: 204 });
      return jres(wrap);
    }

    // ── Key wrap PUT ── (stores caller's own wrap for a namespace they own)
    if (path.endsWith('/namespace/wrap') && method === 'PUT') {
      const body = JSON.parse(init?.body as string) as { vaultDataId: string; wrappedMk: string; alg: string };
      if (!owners.has(`${body.vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      wraps.set(`${body.vaultDataId}:${caller}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return jres({ ok: true });
    }

    // ── addFactorWrap: PUT /namespace/<nsId>/factor/<targetAccountId> ──
    // (cross-account: stores a wrap for a different account in a namespace the caller owns)
    const factorMatch = path.match(/\/namespace\/([^/]+)\/factor\/([^/]+)$/);
    if (factorMatch && method === 'PUT') {
      const [, vaultDataId, targetAccountId] = factorMatch;
      // Caller must own the namespace
      if (!owners.has(`${vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      const body = JSON.parse(init?.body as string) as { wrappedMk: string; alg: string; role: string };
      owners.set(`${vaultDataId}:${targetAccountId}`, body.role);
      wraps.set(`${vaultDataId}:${targetAccountId}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return jres({ ok: true });
    }

    // ── deleteFactorWrap: DELETE /namespace/<nsId>/wrap ──
    // (remove caller's own wrap from a namespace)
    const wrapDeleteMatch = path.match(/\/namespace\/([^/]+)\/wrap$/);
    if (wrapDeleteMatch && method === 'DELETE') {
      const [, vaultDataId] = wrapDeleteMatch;
      wraps.delete(`${vaultDataId}:${caller}`);
      owners.delete(`${vaultDataId}:${caller}`);
      return new Response(null, { status: 204 });
    }

    // ── Namespace-keyed object PUT / GET ──
    const nsObjMatch = path.match(/\/namespace\/([^/]+)\/object\/([^/]+)$/);
    if (nsObjMatch) {
      const [, vaultDataId, appSlug] = nsObjMatch;
      const key = `${vaultDataId}/${appSlug}`;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        const hh = await sha256hex(bytes);
        nsObjects.set(key, { bytes, hash: hh });
        return jres({ contentHash: hh });
      }
      if (method === 'GET') {
        const o = nsObjects.get(key);
        return o ? new Response(toAb(o.bytes)) : new Response(null, { status: 204 });
      }
    }

    // ── Legacy v2 object PUT / GET ──
    if (path.includes('/object/') && !path.includes('/namespace/')) {
      const slug = decodeURIComponent(path.split('/object/')[1]!);
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        const hh = await sha256hex(bytes);
        legacyObjects.set(slug, { bytes, hash: hh });
        return jres({ contentHash: hh });
      }
      if (method === 'GET') {
        const o = legacyObjects.get(slug);
        return o ? new Response(toAb(o.bytes)) : new Response(null, { status: 204 });
      }
    }

    if (path.endsWith('/objects')) {
      return jres({
        objects: [...legacyObjects.entries()].map(([app_slug, o]) => ({
          app_slug,
          size: o.bytes.length,
          content_hash: o.hash,
          updated_at: 'now',
        })),
      });
    }

    if (path.endsWith('/identity') && method === 'DELETE') {
      nsObjects.clear();
      legacyObjects.clear();
      wraps.clear();
      owners.clear();
      accountToNs.clear();
      return jres({ ok: true });
    }

    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;

  return { fetchImpl, nsObjects, wraps, owners, accountToNs };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ensureMasterKey round-trip', () => {
  it('first call mints namespace + wraps a fresh MK; second call unwraps the same MK', async () => {
    const { fetchImpl } = makeMultifactorServer();
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    // First call — should mint namespace + generate + wrap MK
    const { mk: mk1, vaultDataId: ns1 } = await vault.ensureMasterKey();
    expect(mk1).toBeInstanceOf(Uint8Array);
    expect(mk1.length).toBe(32);
    expect(typeof ns1).toBe('string');
    expect(ns1.length).toBeGreaterThan(0);

    // Second call (same instance, cached) — returns the same MK
    const { mk: mk2, vaultDataId: ns2 } = await vault.ensureMasterKey();
    expect(mk2).toEqual(mk1);
    expect(ns2).toBe(ns1);
  });

  it('two vault instances from the same phrase unwrap the same MK', async () => {
    const { fetchImpl } = makeMultifactorServer();

    const vault1 = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const { mk: mk1, vaultDataId: ns1 } = await vault1.ensureMasterKey();

    // A second vault instance from the same phrase on the "same server" (shared fetchImpl)
    const vault2 = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const { mk: mk2, vaultDataId: ns2 } = await vault2.ensureMasterKey();

    expect(mk2).toEqual(mk1);
    expect(ns2).toBe(ns1);
  });
});

describe('addFactor + recoverWith', () => {
  it('primary addFactor → backup recoverWith → same MK', async () => {
    const { fetchImpl } = makeMultifactorServer();

    const primary = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const backup = await Vault.restore(BACKUP_PHRASE, { fetchImpl, storage: memoryStorage() });

    // Primary mints its namespace and MK
    const { mk: primaryMk, vaultDataId } = await primary.ensureMasterKey();

    // Primary adds backup as a factor — wraps MK under backup's seed
    // We expose the seed via a workaround: create the backup vault and use its
    // internal seed. Since seed is private, we call mnemonicToSeed directly.
    const { mnemonicToSeed } = await import('./mnemonic');
    const backupSeed = mnemonicToSeed(BACKUP_PHRASE);
    await primary.addFactor(backup.accountId, backupSeed);

    // Backup vault calls recoverWith to load the MK
    await backup.recoverWith({ primaryVaultDataId: vaultDataId });

    // After recovery, backup's ensureMasterKey returns the same MK
    const { mk: recoveredMk } = await backup.ensureMasterKey();
    expect(recoveredMk).toEqual(primaryMk);
  });

  it('backup can decode a v3 backup written by primary after recoverWith', async () => {
    const { fetchImpl } = makeMultifactorServer();

    const primary = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const backup = await Vault.restore(BACKUP_PHRASE, { fetchImpl, storage: memoryStorage() });

    // Primary mints MK and writes a v3 backup
    const { vaultDataId } = await primary.ensureMasterKey();
    const testData = '{"trip":"kyoto","days":7}';
    await primary.backup('wayfarer', fakeStore(testData));

    // Primary adds backup as a factor
    const { mnemonicToSeed } = await import('./mnemonic');
    const backupSeed = mnemonicToSeed(BACKUP_PHRASE);
    await primary.addFactor(backup.accountId, backupSeed);

    // Backup recovers and restores
    await backup.recoverWith({ primaryVaultDataId: vaultDataId });
    const restoreTarget = fakeStore('');
    const ok = await backup.restoreApp('wayfarer', restoreTarget);

    expect(ok).toBe(true);
    expect(restoreTarget.read()).toBe(testData);
  });
});

describe('backup → restoreApp v3 round-trip', () => {
  it('backup writes v3; restoreApp decodes it correctly', async () => {
    const { fetchImpl } = makeMultifactorServer();
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    const payload = '{"local-first":true,"records":42}';
    await vault.backup('wayfarer', fakeStore(payload));

    const store2 = fakeStore('');
    const ok = await vault.restoreApp('wayfarer', store2);
    expect(ok).toBe(true);
    expect(store2.read()).toBe(payload);
  });

  it('create → backup → restore on new vault instance round-trips', async () => {
    const { fetchImpl } = makeMultifactorServer();

    const { vault, mnemonic } = await Vault.create({ fetchImpl, storage: memoryStorage() });
    await vault.backup('wayfarer', fakeStore('{"key":"value"}'));

    const vault2 = await Vault.restore(mnemonic, { fetchImpl, storage: memoryStorage() });
    const store2 = fakeStore('');
    expect(await vault2.restoreApp('wayfarer', store2)).toBe(true);
    expect(store2.read()).toBe('{"key":"value"}');
  });

  it('backup then status shows backedUp: true', async () => {
    const { fetchImpl } = makeMultifactorServer();
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    expect((await vault.status('wayfarer')).backedUp).toBe(false);
    await vault.backup('wayfarer', fakeStore('data'));
    expect((await vault.status('wayfarer')).backedUp).toBe(true);
  });
});

describe('restoreApp v2 fallback', () => {
  it('restores a legacy v2 object when no v3 namespace object exists', async () => {
    const { fetchImpl } = makeMultifactorServer();

    // Write a v2 object via the legacy transport.put path by directly injecting it
    // into the fake server's legacy objects store.
    // To do this we create a vault, skip ensureMasterKey by calling the legacy
    // encodeIdentityBackup path manually and PUT directly to the legacy endpoint.
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    // Manually create a v2 ciphertext (uses identity-derived key)
    const { mnemonicToSeed } = await import('./mnemonic');
    const { deriveIdentity } = await import('./keys');
    const seed = mnemonicToSeed(PRIMARY_PHRASE);
    const identity = await deriveIdentity(seed);
    const { appBackupKey } = await import('./keys');
    const key = await appBackupKey(identity.vaultKey, 'wayfarer');
    const payload = new TextEncoder().encode('{"legacy":true}');
    const { encodeIdentityBackup } = await import('./envelope');
    const v2ciphertext = await encodeIdentityBackup(payload, 'wayfarer', key);

    // PUT the v2 object via the transport directly (ensure session first via backup mechanism)
    // We inject by triggering an auth session, then using the transport's .put()
    await vault.ensureMasterKey(); // ensures auth session is established

    // Use internal transport to write via legacy path — access via type assertion
    const t = (vault as unknown as { transport: { put(s: string, b: Uint8Array, h: string): unknown } }).transport;
    await t.put('wayfarer', v2ciphertext, '*');

    // Now restoreApp on a fresh vault instance — namespace is empty (no v3), falls back to v2
    const vault2 = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const store = fakeStore('');
    const ok = await vault2.restoreApp('wayfarer', store);

    expect(ok).toBe(true);
    expect(store.read()).toBe('{"legacy":true}');
  });
});

describe('rotatePrimary', () => {
  it('new primary can recover after rotation', async () => {
    const { fetchImpl } = makeMultifactorServer();

    const oldVault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const newVault = await Vault.restore(NEW_PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    // Old primary writes a backup
    const { vaultDataId } = await oldVault.ensureMasterKey();
    const testData = '{"rotate":"test"}';
    await oldVault.backup('wayfarer', fakeStore(testData));

    // Rotate primary — re-wraps MK under new vault's seed
    await oldVault.rotatePrimary(newVault);

    // New primary can recover the MK
    await newVault.recoverWith({ primaryVaultDataId: vaultDataId });
    const { mk: newMk } = await newVault.ensureMasterKey();
    const { mk: oldMk } = await oldVault.ensureMasterKey();
    expect(newMk).toEqual(oldMk);

    // New primary can restore the backup
    const store = fakeStore('');
    const ok = await newVault.restoreApp('wayfarer', store);
    expect(ok).toBe(true);
    expect(store.read()).toBe(testData);
  });
});

describe('VaultTransport namespace method signatures', () => {
  it('exposes all required namespace methods', async () => {
    const { VaultTransport } = await import('./transport');
    expect(typeof VaultTransport.prototype.mintNamespace).toBe('function');
    expect(typeof VaultTransport.prototype.getKeyWrap).toBe('function');
    expect(typeof VaultTransport.prototype.putKeyWrap).toBe('function');
    expect(typeof VaultTransport.prototype.deleteFactorWrap).toBe('function');
    expect(typeof VaultTransport.prototype.addFactorWrap).toBe('function');
    expect(typeof VaultTransport.prototype.getObjectNs).toBe('function');
    expect(typeof VaultTransport.prototype.putObjectNs).toBe('function');
  });
});
