/**
 * Seal-to-identity (ECIES P-256) — encrypt bytes TO a recipient's encryption
 * public key, openable only with their private key. Ported faithfully from
 * `apps/platform/src/lib/collections/sealed-collection-client.ts` (the reviewed
 * sealed-collection scheme): ephemeral ECDH → HKDF-SHA256 → AES-256-GCM, with
 * the version + context + epk + iv bound into both the HKDF `info` and the AAD.
 *
 * This is the substrate for "send a Drop to a person" and future social.
 */
import { b64url, unb64url, randomBytes, toArrayBuffer, utf8 } from './crypto-utils';
import { importEcdhPublicRaw, importEcdhPrivate } from './p256';

export const VAULT_SEAL_VERSION = 1;

export interface SealedEnvelope {
  /** Wire-format version. */
  v: number;
  /** Ephemeral ECDH public key, raw P-256 point, base64url. */
  epk: string;
  /** 12-byte AES-GCM IV, base64url. */
  iv: string;
  /** AES-256-GCM ciphertext, base64url. */
  ct: string;
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** AAD binds the AEAD to the full transcript (version + context + epk + iv). */
function aadFor(context: string, epk: string, iv: string): Uint8Array {
  return utf8(`shippie-vault-seal:v${VAULT_SEAL_VERSION}:${context}:epk=${epk}:iv=${iv}`);
}

async function deriveAesKey(sharedBits: ArrayBuffer, context: string, epk: string): Promise<CryptoKey> {
  const hkdf = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(new Uint8Array(0)),
      info: toArrayBuffer(utf8(`shippie-vault-seal-aes:v${VAULT_SEAL_VERSION}:${context}:epk=${epk}`)),
    },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypt `bytes` to a recipient's raw ECDH public key. `context` scopes the seal. */
export async function sealTo(recipientPublicRaw: Uint8Array, bytes: Uint8Array, context: string): Promise<SealedEnvelope> {
  const recipientPub = await importEcdhPublicRaw(recipientPublicRaw);
  const ephemeral = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const epkStr = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey)));
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipientPub }, ephemeral.privateKey, 256);
  const aesKey = await deriveAesKey(sharedBits, context, epkStr);
  const iv = randomBytes(12);
  const ivStr = b64url(iv);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aadFor(context, epkStr, ivStr)) },
      aesKey,
      toArrayBuffer(bytes),
    ),
  );
  return { v: VAULT_SEAL_VERSION, epk: epkStr, iv: ivStr, ct: b64url(ct) };
}

/** Decrypt a sealed envelope with the recipient's ECDH private JWK + the same `context`. */
export async function openSealed(env: SealedEnvelope, recipientPrivJwk: JsonWebKey, context: string): Promise<Uint8Array> {
  if (env.v !== VAULT_SEAL_VERSION) throw new Error('Unsupported sealed envelope version');
  const recipientPriv = await importEcdhPrivate(recipientPrivJwk);
  const ephemeralPub = await importEcdhPublicRaw(unb64url(env.epk));
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephemeralPub }, recipientPriv, 256);
  const aesKey = await deriveAesKey(sharedBits, context, env.epk);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(unb64url(env.iv)), additionalData: toArrayBuffer(aadFor(context, env.epk, env.iv)) },
      aesKey,
      toArrayBuffer(unb64url(env.ct)),
    ),
  );
}
