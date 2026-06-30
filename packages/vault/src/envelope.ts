/**
 * v2 identity-keyed backup envelope — self-contained so the vault client stays
 * lean (no wa-sqlite). It is byte-for-byte compatible with
 * `@shippie/local-db`'s `encodeIdentityBackup` (same SHIPPIEBAK framing, version
 * byte, header, and AAD); `envelope.test.ts` cross-checks that with local-db.
 */
import {
  SHIPPIE_BACKUP_MAGIC,
  SHIPPIE_BACKUP_VERSION_IDENTITY,
  SHIPPIE_BACKUP_VERSION_ENVELOPE_MK,
  type ShippieBackupHeader,
} from '@shippie/local-runtime-contract';
import { toArrayBuffer } from './crypto-utils';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const NONCE_BYTES = 12;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function base64ToBytes(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes)));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function importAesGcmRaw(key32: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', toArrayBuffer(key32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function pack(header: ShippieBackupHeader, ciphertext: Uint8Array, version = SHIPPIE_BACKUP_VERSION_IDENTITY): Uint8Array {
  const magic = encoder.encode(SHIPPIE_BACKUP_MAGIC);
  const headerBytes = encoder.encode(JSON.stringify(header));
  const headerLength = new Uint8Array(4);
  new DataView(headerLength.buffer).setUint32(0, headerBytes.byteLength, false);
  const out = new Uint8Array(magic.length + 1 + 4 + headerBytes.length + ciphertext.length);
  let off = 0;
  out.set(magic, off); off += magic.length;
  out[off] = version; off += 1;
  out.set(headerLength, off); off += 4;
  out.set(headerBytes, off); off += headerBytes.length;
  out.set(ciphertext, off);
  return out;
}

function unpack(bytes: Uint8Array, expectedVersion?: number): { header: ShippieBackupHeader; ciphertext: Uint8Array } {
  const magicBytes = encoder.encode(SHIPPIE_BACKUP_MAGIC);
  if (decoder.decode(bytes.slice(0, magicBytes.length)) !== SHIPPIE_BACKUP_MAGIC) throw new Error('Invalid Shippie backup magic');
  const version = bytes[magicBytes.length];
  const allowedVersions = expectedVersion !== undefined
    ? [expectedVersion]
    : [SHIPPIE_BACKUP_VERSION_IDENTITY, SHIPPIE_BACKUP_VERSION_ENVELOPE_MK];
  if (!allowedVersions.includes(version!)) throw new Error(`Unsupported backup version: ${version}`);
  const headerOffset = magicBytes.length + 1;
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset + headerOffset, 4).getUint32(0, false);
  const headerStart = headerOffset + 4;
  const headerEnd = headerStart + headerLength;
  const header = JSON.parse(decoder.decode(bytes.slice(headerStart, headerEnd))) as ShippieBackupHeader;
  return { header, ciphertext: bytes.slice(headerEnd) };
}

/** Encrypt `plaintext` for `appSlug` under a raw 32-byte identity-derived key. */
export async function encodeIdentityBackup(plaintext: Uint8Array, appSlug: string, key32: Uint8Array): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const key = await importAesGcmRaw(key32);
  const aad = encoder.encode(`shippie-vault-backup:v2:${appSlug}`);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: toArrayBuffer(aad) },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  const header: ShippieBackupHeader = {
    appId: appSlug,
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    kdf: 'hkdf-identity',
    salt: '',
    nonce: bytesToBase64(nonce),
    tables: [],
    contentHash: await sha256Hex(plaintext),
    info: appSlug,
  };
  return pack(header, ciphertext);
}

/** Decrypt a v2 identity backup. Throws on wrong key, wrong app, or tamper. */
export async function decodeIdentityBackup(container: Uint8Array, appSlug: string, key32: Uint8Array): Promise<Uint8Array> {
  const { header, ciphertext } = unpack(container, SHIPPIE_BACKUP_VERSION_IDENTITY);
  if (header.kdf !== 'hkdf-identity') throw new Error('Not an identity backup');
  const key = await importAesGcmRaw(key32);
  const aad = encoder.encode(`shippie-vault-backup:v2:${appSlug}`);
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(header.nonce)), additionalData: toArrayBuffer(aad) },
      key,
      toArrayBuffer(ciphertext),
    ),
  );
  if ((await sha256Hex(plaintext)) !== header.contentHash) throw new Error('Backup content hash mismatch');
  return plaintext;
}

/**
 * Encrypt `plaintext` for `appSlug` under a 32-byte master key (v3 envelope-mk).
 * AAD = UTF8("shippie-vault-backup:v3:" + appSlug) binds the ciphertext to its app.
 */
export async function encodeEnvelopeMkBackup(
  plaintext: Uint8Array,
  appSlug: string,
  mk: Uint8Array,
): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const key = await importAesGcmRaw(mk);
  const aad = encoder.encode(`shippie-vault-backup:v3:${appSlug}`);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: toArrayBuffer(aad) },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  const header: ShippieBackupHeader = {
    appId: appSlug,
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    kdf: 'envelope-mk',
    salt: '',
    nonce: bytesToBase64(nonce),
    tables: [],
    contentHash: await sha256Hex(plaintext),
    info: appSlug,
  };
  return pack(header, ciphertext, SHIPPIE_BACKUP_VERSION_ENVELOPE_MK);
}

/**
 * Decrypt a v3 envelope-mk backup.
 * Throws on wrong MK, wrong app slug (AAD mismatch), or tamper.
 */
export async function decodeEnvelopeMkBackup(
  container: Uint8Array,
  appSlug: string,
  mk: Uint8Array,
): Promise<Uint8Array> {
  const { header, ciphertext } = unpack(container, SHIPPIE_BACKUP_VERSION_ENVELOPE_MK);
  if (header.kdf !== 'envelope-mk') throw new Error('Not a v3 envelope-mk backup');
  const key = await importAesGcmRaw(mk);
  const aad = encoder.encode(`shippie-vault-backup:v3:${appSlug}`);
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(header.nonce)), additionalData: toArrayBuffer(aad) },
      key,
      toArrayBuffer(ciphertext),
    ),
  );
  if ((await sha256Hex(plaintext)) !== header.contentHash) throw new Error('Backup content hash mismatch');
  return plaintext;
}
