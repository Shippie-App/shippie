/**
 * Task 5 — Sync-keys-from-MK tests.
 *
 * Verifies that:
 *   1. deriveSyncKeysFromMK is deterministic (same MK → same keys).
 *   2. Different MKs → different keys.
 *   3. Vault.syncKeys() returns MK-derived keys when ensureMasterKey succeeds.
 *   4. Vault.syncKeys() falls back to phrase-derived keys when MK is unavailable.
 *   5. CORE: a primary Vault and a Vault recovered via the backup factor
 *      (same namespace, same MK) return the SAME syncKeys() — they meet on relay.
 */

import { describe, expect, it } from 'bun:test';
import { deriveSyncKeysFromMK } from './keys';
import { Vault } from './vault';
import { memoryStorage } from './identity-store';
import { mnemonicToSeed } from './mnemonic';
import { randomBytes } from './crypto-utils';

// ── Test phrases ──────────────────────────────────────────────────────────────

const PRIMARY_PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BACKUP_PHRASE =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

// ── Helpers ───────────────────────────────────────────────────────────────────

function toAb(b: Uint8Array): ArrayBuffer {
  const a = new ArrayBuffer(b.byteLength);
  new Uint8Array(a).set(b);
  return a;
}

function jres(o: unknown): Response {
  return new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
}

/**
 * Minimal fake server — same pattern as multifactor.test.ts but trimmed to
 * what these tests need: namespace mint, key wrap GET/PUT, addFactorWrap.
 */
function makeFakeServer() {
  const wraps = new Map<string, { wrappedMk: string; alg: string }>();
  const owners = new Map<string, string>();
  const accountToNs = new Map<string, string>();
  const tokenToAccount = new Map<string, string>();
  let pendingAccount = '';
  let seq = 0;

  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;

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

    if (path.endsWith('/namespace') && method === 'POST') {
      const existing = accountToNs.get(caller);
      if (existing) return jres({ vaultDataId: existing });
      const vaultDataId = `ns-${caller.replace('acct-', '')}-${++seq}`;
      accountToNs.set(caller, vaultDataId);
      owners.set(`${vaultDataId}:${caller}`, 'primary');
      return jres({ vaultDataId });
    }

    if (path.endsWith('/namespace/wrap') && method === 'GET') {
      const vaultDataId = h['x-vault-data-id'] ?? '';
      if (!owners.has(`${vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      const wrap = wraps.get(`${vaultDataId}:${caller}`);
      if (!wrap) return new Response(null, { status: 204 });
      return jres(wrap);
    }

    if (path.endsWith('/namespace/wrap') && method === 'PUT') {
      const body = JSON.parse(init?.body as string) as { vaultDataId: string; wrappedMk: string; alg: string };
      if (!owners.has(`${body.vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      wraps.set(`${body.vaultDataId}:${caller}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return jres({ ok: true });
    }

    // addFactorWrap: PUT /namespace/<nsId>/factor/<targetAccountId>
    const factorMatch = path.match(/\/namespace\/([^/]+)\/factor\/([^/]+)$/);
    if (factorMatch && method === 'PUT') {
      const [, vaultDataId, targetAccountId] = factorMatch;
      if (!owners.has(`${vaultDataId}:${caller}`)) return new Response(null, { status: 403 });
      const body = JSON.parse(init?.body as string) as { wrappedMk: string; alg: string; role: string };
      owners.set(`${vaultDataId}:${targetAccountId}`, body.role);
      wraps.set(`${vaultDataId}:${targetAccountId}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return jres({ ok: true });
    }

    // Namespace objects (stub — not needed for sync key tests)
    if (path.includes('/namespace/') && path.includes('/object/')) {
      return new Response(null, { status: 204 });
    }

    if (path.endsWith('/identity') && method === 'DELETE') {
      return jres({ ok: true });
    }

    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;

  return { fetchImpl };
}

// ── deriveSyncKeysFromMK unit tests ──────────────────────────────────────────

describe('deriveSyncKeysFromMK', () => {
  it('is deterministic: same MK → same keys', async () => {
    const mk = randomBytes(32);
    const a = await deriveSyncKeysFromMK(mk);
    const b = await deriveSyncKeysFromMK(mk);
    expect(a.syncRoomId).toBe(b.syncRoomId);
    expect(a.syncSecret).toBe(b.syncSecret);
  });

  it('different MKs → different keys', async () => {
    const mk1 = randomBytes(32);
    const mk2 = randomBytes(32);
    const a = await deriveSyncKeysFromMK(mk1);
    const b = await deriveSyncKeysFromMK(mk2);
    expect(a.syncRoomId).not.toBe(b.syncRoomId);
    expect(a.syncSecret).not.toBe(b.syncSecret);
  });

  it('syncRoomId starts with "vault-" and syncSecret is url-safe base64', async () => {
    const mk = randomBytes(32);
    const { syncRoomId, syncSecret } = await deriveSyncKeysFromMK(mk);
    expect(syncRoomId.startsWith('vault-')).toBe(true);
    expect(syncRoomId).not.toMatch(/[+/=]/);
    expect(syncSecret).not.toMatch(/[+/=]/);
  });

  it('syncRoomId ≠ syncSecret (room id and channel key are distinct)', async () => {
    const mk = randomBytes(32);
    const { syncRoomId, syncSecret } = await deriveSyncKeysFromMK(mk);
    expect(syncRoomId).not.toBe(syncSecret);
  });

  it('MK-derived keys differ from phrase-derived v1 sync keys', async () => {
    const { deriveIdentity } = await import('./keys');
    const seed = mnemonicToSeed(PRIMARY_PHRASE);
    const identity = await deriveIdentity(seed);
    // The MK is not derived from the phrase — use it as a surrogate random MK.
    // In practice the MK is random; the important invariant is label separation.
    const mk = identity.vaultKey; // deterministic but not the sync key material
    const mkKeys = await deriveSyncKeysFromMK(mk);
    expect(mkKeys.syncRoomId).not.toBe(identity.syncRoomId);
    expect(mkKeys.syncSecret).not.toBe(identity.syncSecret);
  });
});

// ── Vault.syncKeys() integration tests ───────────────────────────────────────

describe('Vault.syncKeys()', () => {
  it('returns MK-derived keys when ensureMasterKey succeeds', async () => {
    const { fetchImpl } = makeFakeServer();
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    const keys = await vault.syncKeys();
    expect(keys.syncRoomId.startsWith('vault-')).toBe(true);
    expect(keys.syncSecret.length).toBeGreaterThan(0);

    // Must differ from phrase-derived identity sync keys (v1 label vs v2 label)
    expect(keys.syncRoomId).not.toBe(vault.syncRoomId);
    expect(keys.syncSecret).not.toBe(vault.syncSecret);
  });

  it('is cached: second call returns same object reference', async () => {
    const { fetchImpl } = makeFakeServer();
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });

    const first = await vault.syncKeys();
    const second = await vault.syncKeys();
    expect(first).toBe(second); // reference equality — same cached object
  });

  it('falls back to phrase-derived keys when MK is unavailable (network error)', async () => {
    // fetchImpl that always rejects
    const brokenFetch = (() => Promise.reject(new Error('network down'))) as unknown as typeof fetch;
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl: brokenFetch, storage: memoryStorage() });

    const keys = await vault.syncKeys();
    // Fallback must return phrase-derived keys, not throw
    expect(keys.syncRoomId).toBe(vault.syncRoomId);
    expect(keys.syncSecret).toBe(vault.syncSecret);
  });

  it('falls back to phrase-derived keys when server returns 401 (no auth)', async () => {
    const unauthorizedFetch = (() => Promise.resolve(new Response(null, { status: 401 }))) as unknown as typeof fetch;
    const vault = await Vault.restore(PRIMARY_PHRASE, { fetchImpl: unauthorizedFetch, storage: memoryStorage() });

    const keys = await vault.syncKeys();
    expect(keys.syncRoomId).toBe(vault.syncRoomId);
    expect(keys.syncSecret).toBe(vault.syncSecret);
  });

  /**
   * CORE TEST — Task 5 correctness.
   *
   * A primary Vault and a Vault recovered via the backup factor
   * (same namespace, same MK) must return the SAME syncKeys() so they
   * meet on the relay rather than landing in different rooms.
   */
  it('primary and backup-factor vault derive the SAME syncKeys() — they meet on the relay', async () => {
    const { fetchImpl } = makeFakeServer();

    const primary = await Vault.restore(PRIMARY_PHRASE, { fetchImpl, storage: memoryStorage() });
    const backup = await Vault.restore(BACKUP_PHRASE, { fetchImpl, storage: memoryStorage() });

    // Sanity: phrase-derived sync rooms are different (this is the bug we're fixing)
    expect(primary.syncRoomId).not.toBe(backup.syncRoomId);

    // Primary mints its namespace + MK
    const { vaultDataId } = await primary.ensureMasterKey();

    // Primary registers backup phrase as a factor (wraps MK under backup's seed)
    const backupSeed = mnemonicToSeed(BACKUP_PHRASE);
    await primary.addFactor(backup.accountId, backupSeed);

    // Backup loads the shared MK via recoverWith
    await backup.recoverWith({ primaryVaultDataId: vaultDataId });

    // Now both should derive the same MK-based sync keys
    const primaryKeys = await primary.syncKeys();
    const backupKeys = await backup.syncKeys();

    expect(primaryKeys.syncRoomId).toBe(backupKeys.syncRoomId);
    expect(primaryKeys.syncSecret).toBe(backupKeys.syncSecret);
  });
});
