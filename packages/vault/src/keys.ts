/**
 * Identity derivation: a BIP39 seed → three purpose-separated keys + an opaque
 * account id. Distinct HKDF `info` labels guarantee no key is reused across
 * signing, encryption, and backup.
 */
import { scalarToP256Jwk, type P256Key } from './p256';
import { hkdf, sha256, b64url, utf8 } from './crypto-utils';

const IDENTITY_SALT = utf8('shippie-vault:v1');
const APP_SALT = utf8('shippie-vault-app:v1');

export interface VaultIdentity {
  /** `b64url(sha256(signing public point))` — the only id the server learns. */
  accountId: string;
  /** ECDSA P-256 — proves control of the identity (signature challenge). */
  signing: P256Key;
  /** ECDH P-256 — lets others seal things to this identity (Drops/social). */
  encryption: P256Key;
  /** AES-256 root key for this identity's own backups (never leaves the device). */
  vaultKey: Uint8Array;
  /**
   * Opaque relay room id for this identity's live multi-device sync. The relay
   * (and Shippie) only ever learn this — never the phrase. Two devices unlocked
   * with the same phrase derive the same room id and meet there.
   */
  syncRoomId: string;
  /**
   * High-entropy passphrase for the live-sync E2E channel. Derived with a
   * DIFFERENT HKDF label than the room id, so knowing the room id (which the
   * relay does) reveals nothing about the key that decrypts the traffic.
   */
  syncSecret: string;
}

/** Derive the full identity from a 64-byte BIP39 seed. Deterministic. */
export async function deriveIdentity(seed: Uint8Array): Promise<VaultIdentity> {
  const signScalar = await hkdf(seed, IDENTITY_SALT, 'sign:p256', 32);
  const encScalar = await hkdf(seed, IDENTITY_SALT, 'encrypt:p256', 32);
  const vaultKey = await hkdf(seed, IDENTITY_SALT, 'vault:aes256', 32);
  const syncRoomRaw = await hkdf(seed, IDENTITY_SALT, 'sync-room:v1', 16);
  const syncSecretRaw = await hkdf(seed, IDENTITY_SALT, 'sync-key:v1', 32);
  const signing = scalarToP256Jwk(signScalar);
  const encryption = scalarToP256Jwk(encScalar);
  const accountId = b64url(await sha256(signing.publicRaw));
  return {
    accountId,
    signing,
    encryption,
    vaultKey,
    syncRoomId: `vault-${b64url(syncRoomRaw)}`,
    syncSecret: b64url(syncSecretRaw),
  };
}

/** A per-app backup subkey, so one app's vault can't read another's. */
export function appBackupKey(vaultKey: Uint8Array, appSlug: string): Promise<Uint8Array> {
  return hkdf(vaultKey, APP_SALT, appSlug, 32);
}

/**
 * Derive sync room id + secret from the shared namespace master key.
 *
 * Uses v2 info labels so these never collide with phrase-derived v1 sync keys.
 * Because the MK is shared across all factors of a namespace (primary + backup
 * phrases), all factors derive the SAME sync room and secret, so they meet on
 * the relay automatically.
 */
export async function deriveSyncKeysFromMK(mk: Uint8Array): Promise<{ syncRoomId: string; syncSecret: string }> {
  const roomIdBytes = await hkdf(mk, IDENTITY_SALT, 'sync-room:v2', 16);
  const secretBytes = await hkdf(mk, IDENTITY_SALT, 'sync-key:v2', 32);
  return {
    syncRoomId: 'vault-' + b64url(roomIdBytes),
    syncSecret: b64url(secretBytes),
  };
}
