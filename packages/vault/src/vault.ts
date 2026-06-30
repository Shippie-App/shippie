/**
 * The Vault facade: create/restore/resume an identity, and back up / restore an
 * app's local state as zero-knowledge ciphertext. App builders use only this.
 */
import { generateMnemonic, validateMnemonic, mnemonicToSeed } from './mnemonic';
import { deriveIdentity, appBackupKey, deriveSyncKeysFromMK, type VaultIdentity } from './keys';
import { encodeIdentityBackup, decodeIdentityBackup, encodeEnvelopeMkBackup, decodeEnvelopeMkBackup } from './envelope';
import { VaultTransport } from './transport';
import { defaultStorage, type IdentityStorage } from './identity-store';
import { sealTransfer, openTransfer, fetchTransferEnvelope } from './transfer';
import { b64url, unb64url, randomBytes } from './crypto-utils';
import { importEcdsaPrivate } from './p256';
import { wrapMasterKey, unwrapMasterKey } from './master-key';
import type { SnapshotStore } from '@shippie/local-runtime-contract';

export interface VaultOpts {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  storage?: IdentityStorage;
}

export class Vault {
  /** Cached master key (32 bytes) — loaded lazily via ensureMasterKey(). */
  private masterKey: Uint8Array | null = null;
  /** The vault_data_id this identity's namespace was assigned. */
  private vaultDataId: string | null = null;
  /** Cached MK-derived sync keys — loaded lazily via syncKeys(). */
  private _cachedSyncKeys?: { syncRoomId: string; syncSecret: string };

  private constructor(
    private identity: VaultIdentity,
    private mnemonic: string,
    private transport: VaultTransport,
    private storage: IdentityStorage,
    /** 64-byte BIP39 seed — used as factorSeed for MK wrap/unwrap. */
    private seed: Uint8Array,
  ) {}

  /** Mint a brand-new identity; returns the Vault + the recovery phrase to show once. */
  static async create(opts: VaultOpts = {}): Promise<{ vault: Vault; mnemonic: string }> {
    const mnemonic = generateMnemonic();
    return { vault: await Vault.fromMnemonic(mnemonic, opts, true), mnemonic };
  }

  /** Restore an identity from a recovery phrase (e.g. on a new device). */
  static async restore(mnemonic: string, opts: VaultOpts = {}): Promise<Vault> {
    if (!validateMnemonic(mnemonic)) throw new Error('invalid recovery phrase');
    return Vault.fromMnemonic(mnemonic.trim().toLowerCase().replace(/\s+/g, ' '), opts, true);
  }

  /** Resume from device storage, or null if backup was never set up here. */
  static async resume(opts: VaultOpts = {}): Promise<Vault | null> {
    const storage = opts.storage ?? defaultStorage();
    const mnemonic = await storage.get();
    if (!mnemonic || !validateMnemonic(mnemonic)) return null;
    return Vault.fromMnemonic(mnemonic, { ...opts, storage }, false);
  }

  private static async fromMnemonic(mnemonic: string, opts: VaultOpts, persist: boolean): Promise<Vault> {
    const seed = mnemonicToSeed(mnemonic);
    const identity = await deriveIdentity(seed);
    const storage = opts.storage ?? defaultStorage();
    if (persist) await storage.set(mnemonic);
    const transport = new VaultTransport({ baseUrl: opts.baseUrl, fetchImpl: opts.fetchImpl, identity });
    return new Vault(identity, mnemonic, transport, storage, seed);
  }

  get accountId(): string {
    return this.identity.accountId;
  }
  /** The recovery phrase — for the "show your phrase" UI. */
  get recoveryPhrase(): string {
    return this.mnemonic;
  }
  /** This identity's encryption public key — others seal to it. */
  get encryptionPublicRaw(): Uint8Array {
    return this.identity.encryption.publicRaw;
  }
  /** Opaque relay room id for live multi-device sync (relay never sees the phrase). */
  get syncRoomId(): string {
    return this.identity.syncRoomId;
  }
  /** E2E passphrase for the live-sync channel (distinct from the room id). */
  get syncSecret(): string {
    return this.identity.syncSecret;
  }

  /**
   * Derive sync keys from the shared namespace master key (MK).
   *
   * Because the MK is the same for all factors of a namespace (primary phrase +
   * any backup phrases added via addFactor), both factors derive the SAME room
   * id and secret and will meet on the relay.
   *
   * Falls back to the phrase-derived identity keys if the MK is unavailable
   * (e.g. no network on first boot, or before ensureMasterKey has been called).
   * The fallback keeps existing single-factor behaviour intact.
   */
  async syncKeys(): Promise<{ syncRoomId: string; syncSecret: string }> {
    if (this._cachedSyncKeys) return this._cachedSyncKeys;
    try {
      const { mk } = await this.ensureMasterKey();
      this._cachedSyncKeys = await deriveSyncKeysFromMK(mk);
      return this._cachedSyncKeys;
    } catch {
      // Graceful fallback: phrase-derived keys so sync still works offline.
      return { syncRoomId: this.identity.syncRoomId, syncSecret: this.identity.syncSecret };
    }
  }

  /**
   * Lazily derive or retrieve the namespace master key.
   *
   * Flow:
   *   1. Mint namespace on server (idempotent — returns existing if already created).
   *   2. Try to fetch existing wrapped MK for this factor.
   *   3. If found: unwrap it with this identity's seed.
   *   4. If not: generate a fresh MK, wrap it, and store it.
   *
   * Result is cached for the lifetime of this Vault instance.
   */
  async ensureMasterKey(): Promise<{ mk: Uint8Array; vaultDataId: string }> {
    if (this.masterKey && this.vaultDataId) {
      return { mk: this.masterKey, vaultDataId: this.vaultDataId };
    }

    const { vaultDataId } = await this.transport.mintNamespace();
    this.vaultDataId = vaultDataId;

    const existing = await this.transport.getKeyWrap(vaultDataId);
    if (existing) {
      const wrapped = unb64url(existing.wrappedMk);
      this.masterKey = await unwrapMasterKey(wrapped, this.seed, vaultDataId);
    } else {
      const mk = randomBytes(32);
      const wrapped = await wrapMasterKey(mk, this.seed, vaultDataId);
      await this.transport.putKeyWrap(vaultDataId, b64url(wrapped), 'aes-gcm-256-hkdf-sha256');
      this.masterKey = mk;
    }

    return { mk: this.masterKey, vaultDataId };
  }

  /** Snapshot → encrypt with MK (v3 envelope) → upload. Last-write-wins on conflict. */
  async backup(appSlug: string, store: SnapshotStore): Promise<void> {
    const plaintext = await store.snapshot();
    const { mk, vaultDataId } = await this.ensureMasterKey();
    const key = await appBackupKey(mk, appSlug);
    const ciphertext = await encodeEnvelopeMkBackup(plaintext, appSlug, key);
    // Use namespace-keyed path (v3)
    let result = await this.transport.putObjectNs(vaultDataId, appSlug, ciphertext);
    if ('conflict' in result) {
      result = await this.transport.putObjectNs(vaultDataId, appSlug, ciphertext);
      if ('conflict' in result) throw new Error('vault backup conflict (retry failed)');
    }
  }

  /**
   * Download → decrypt → rehydrate the store.
   * Tries v3 (namespace-keyed MK path) first; falls back to v2 (identity-derived key).
   * Returns false if no backup exists on either path.
   */
  async restoreApp(appSlug: string, store: SnapshotStore): Promise<boolean> {
    // Try v3 MK path
    try {
      const { mk, vaultDataId } = await this.ensureMasterKey();
      const key = await appBackupKey(mk, appSlug);
      const ciphertext = await this.transport.getObjectNs(vaultDataId, appSlug);
      if (ciphertext) {
        const plaintext = await decodeEnvelopeMkBackup(ciphertext, appSlug, key);
        await store.restore(plaintext);
        return true;
      }
    } catch {
      // Fall through to v2 path
    }

    // v2 fallback: legacy account_id-keyed object with identity-derived key
    const legacyCiphertext = await this.transport.get(appSlug);
    if (!legacyCiphertext) return false;
    const legacyKey = await appBackupKey(this.identity.vaultKey, appSlug);
    const plaintext = await decodeIdentityBackup(legacyCiphertext, appSlug, legacyKey);
    await store.restore(plaintext);
    // Lazy migration: next call to backup() will write v3
    return true;
  }

  /**
   * Register a backup factor so it can recover this vault's encrypted data.
   *
   * This wraps the namespace MK under the backup identity's seed and stores it
   * via the addFactorWrap server route. The server must expose a cross-account
   * PUT endpoint for this to work end-to-end.
   *
   * NOTE: The Task 3 server does not yet expose the addFactor endpoint.
   * This is documented as a server-side gap. The client code is complete.
   *
   * @param backupAccountId - The accountId of the backup vault identity
   * @param backupSeed - The 64-byte BIP39 seed of the backup phrase
   */
  async addFactor(backupAccountId: string, backupSeed: Uint8Array): Promise<void> {
    const { mk, vaultDataId } = await this.ensureMasterKey();
    const wrappedForBackup = await wrapMasterKey(mk, backupSeed, vaultDataId);
    await this.transport.addFactorWrap(
      vaultDataId,
      backupAccountId,
      b64url(wrappedForBackup),
      'aes-gcm-256-hkdf-sha256',
      'backup',
    );
  }

  /**
   * Called on a backup vault to load the MK from a primary's namespace.
   *
   * The primary must have called addFactor() with this vault's accountId
   * and seed first. After this call, backup()/restoreApp() use the shared MK.
   *
   * @param opts.primaryVaultDataId - The vaultDataId from the primary namespace
   */
  async recoverWith(opts: { primaryVaultDataId: string }): Promise<void> {
    const row = await this.transport.getKeyWrap(opts.primaryVaultDataId);
    if (!row) throw new Error('No wrapped key found for this factor in the given namespace');
    const wrapped = unb64url(row.wrappedMk);
    this.masterKey = await unwrapMasterKey(wrapped, this.seed, opts.primaryVaultDataId);
    this.vaultDataId = opts.primaryVaultDataId;
  }

  /**
   * Rotate the primary phrase: re-wraps the current MK under a new identity's seed,
   * stores it for the new identity, and revokes the old primary's wrap.
   *
   * NOTE: The revoke step uses deleteFactorWrap which requires a server route that
   * does not exist in Task 3. The re-wrap step (addFactorWrap) also requires the
   * cross-account endpoint. Both are documented as server-side gaps.
   *
   * @param newVault - A Vault instance for the new primary phrase
   */
  async rotatePrimary(newVault: Vault): Promise<void> {
    const { mk, vaultDataId } = await this.ensureMasterKey();
    const wrappedForNew = await wrapMasterKey(mk, newVault.seed, vaultDataId);
    // Register new identity as primary (requires server cross-account route)
    await this.transport.addFactorWrap(
      vaultDataId,
      newVault.accountId,
      b64url(wrappedForNew),
      'aes-gcm-256-hkdf-sha256',
      'primary',
    );
    // Revoke old primary's wrap (requires server delete-factor route)
    await this.transport.deleteFactorWrap(vaultDataId);
  }

  async status(appSlug: string): Promise<{ backedUp: boolean; updatedAt?: string }> {
    // Check namespace-keyed path (v3) first
    try {
      const { vaultDataId } = await this.ensureMasterKey();
      const bytes = await this.transport.getObjectNs(vaultDataId, appSlug);
      if (bytes) return { backedUp: true };
    } catch {
      // Fall through to legacy list
    }
    // Legacy v2 check
    const meta = (await this.transport.list()).find((o) => o.app_slug === appSlug);
    return meta ? { backedUp: true, updatedAt: meta.updated_at } : { backedUp: false };
  }

  /** Wipe everything from the server + this device. */
  async erase(): Promise<void> {
    await this.transport.eraseAll();
    await this.storage.clear();
  }

  /** Forget this device's local Vault phrase without deleting cloud backups. */
  async forgetDevice(): Promise<void> {
    await this.storage.clear();
  }

  /** Seal the recovery phrase and upload it as a one-time transfer envelope. Returns the transfer URL. */
  async createTransfer(opts: { origin?: string } = {}): Promise<{ transferId: string; url: string }> {
    const { envelope, keyB64 } = await sealTransfer(this.mnemonic);
    const transferId = await this.transport.createTransfer(envelope);
    const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : '');
    return { transferId, url: `${origin}/v/${transferId}#k=${keyB64}` };
  }

  /** Fetch a transfer envelope by ID, decrypt it with the key fragment, and restore the vault. */
  static async redeemTransfer(transferId: string, keyB64: string, opts: VaultOpts = {}): Promise<Vault> {
    const envelope = await fetchTransferEnvelope(transferId, { baseUrl: opts.baseUrl, fetchImpl: opts.fetchImpl });
    if (!envelope) throw new Error('transfer expired or already used');
    const mnemonic = await openTransfer(envelope, keyB64);
    return Vault.restore(mnemonic, opts);
  }

  /**
   * Prove this vault identity to the Shippie shell and obtain a Lucia cookie
   * session. Flow: register (idempotent) → phrase challenge → sign nonce → POST auth.
   *
   * Returns `{ ok, userId, isAnonymous }` from the server on success.
   * The server sets the `shippie_session` cookie via Set-Cookie; the browser
   * stores it automatically because the POSTs carry `credentials: 'include'`.
   *
   * Throws on non-200 responses. Phase 1 only — no device-verified cookie.
   */
  async proveToShell(
    opts: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
  ): Promise<{ ok: boolean; userId: string; isAnonymous: boolean }> {
    const base = opts.baseUrl ?? '';
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);

    const signingPubkey = b64url(this.identity.signing.publicRaw);
    const encryptionPubkey = b64url(this.identity.encryption.publicRaw);

    // Derive the private key once — reused for both signatures below.
    const priv = await importEcdsaPrivate(this.identity.signing.jwk);

    // 1. Sign the register self-attestation (same format as VaultTransport.register).
    //    This is the canonical register signature: over "shippie-vault-register:v1:<signingPubkey>".
    const registerMessage = `shippie-vault-register:v1:${signingPubkey}`;
    const registerSigBytes = new Uint8Array(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        priv,
        new TextEncoder().encode(registerMessage),
      ),
    );
    const registerSig = b64url(registerSigBytes);

    // 2. Register the vault identity (idempotent — ON CONFLICT DO NOTHING server-side).
    const regRes = await fetchImpl(`${base}/__shippie/vault/identity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signingPubkey, encryptionPubkey, sig: registerSig }),
    });
    if (!regRes.ok) throw new Error(`vault register failed: ${regRes.status}`);

    // 3. Get a single-use nonce from the phrase-auth challenge endpoint.
    const chRes = await fetchImpl(`${base}/__shippie/auth/phrase/challenge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signingPubkey }),
      credentials: 'include',
    });
    if (!chRes.ok) throw new Error(`phrase challenge failed: ${chRes.status}`);
    const { nonce } = (await chRes.json()) as { nonce: string };

    // 4. Sign the nonce challenge (distinct from the register self-sig).
    const authMessage = `shippie-vault-auth:v1:${nonce}`;
    const authSigBytes = new Uint8Array(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        priv,
        new TextEncoder().encode(authMessage),
      ),
    );
    const sig = b64url(authSigBytes);

    // 5. POST to the phrase-auth route — server registers-if-new then mints a Lucia session.
    //    credentials: 'include' so the browser stores the Set-Cookie session automatically.
    const authRes = await fetchImpl(`${base}/__shippie/auth/phrase`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signingPubkey, encryptionPubkey, nonce, sig, registerSig }),
      credentials: 'include',
    });
    if (!authRes.ok) throw new Error(`phrase auth failed: ${authRes.status}`);

    return (await authRes.json()) as { ok: boolean; userId: string; isAnonymous: boolean };
  }
}
