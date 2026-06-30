/**
 * Master-key wrap/unwrap for multi-factor vault recovery.
 *
 * The per-namespace master key (MK, 32 random bytes) is the root data key.
 * Each factor wraps MK under AES-GCM using a key derived from that factor's
 * phrase seed via HKDF. The AAD binds the wrap to a specific vault_data_id
 * namespace — a wrap row cannot be transplanted to a different namespace.
 *
 * Construction:
 *   wrapKey = HKDF(factorSeed, WRAP_SALT, 'shippie-vault-wrap:v1', 32)
 *   nonce   = crypto.getRandomValues(12 bytes)
 *   wrapped = nonce ‖ AES-GCM(wrapKey, MK, iv=nonce, aad=AAD)
 *   AAD     = UTF8("shippie-vault-wrap:v1:" + vault_data_id)
 */
import { hkdf, utf8, toArrayBuffer, randomBytes } from './crypto-utils';

const WRAP_SALT = utf8('shippie-vault-wrap:v1');
const NONCE_BYTES = 12;

async function deriveWrapKey(factorSeed: Uint8Array): Promise<CryptoKey> {
  const rawKey = await hkdf(factorSeed, WRAP_SALT, 'shippie-vault-wrap:v1', 32);
  return crypto.subtle.importKey('raw', toArrayBuffer(rawKey), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function aadBytes(vaultDataId: string): ArrayBuffer {
  return toArrayBuffer(utf8(`shippie-vault-wrap:v1:${vaultDataId}`));
}

/**
 * Generate a fresh random 32-byte master data key.
 * Call once per namespace; wrap under each registered factor.
 */
export function generateMasterKey(): Uint8Array {
  return randomBytes(32);
}

/**
 * Wrap `mk` (32 bytes) under a key derived from `factorSeed`.
 * Returns nonce‖ciphertext (Uint8Array).
 */
export async function wrapMasterKey(
  mk: Uint8Array,
  factorSeed: Uint8Array,
  vaultDataId: string,
): Promise<Uint8Array> {
  const nonce = randomBytes(NONCE_BYTES);
  const key = await deriveWrapKey(factorSeed);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: aadBytes(vaultDataId) },
      key,
      toArrayBuffer(mk),
    ),
  );
  const out = new Uint8Array(NONCE_BYTES + ciphertext.length);
  out.set(nonce, 0);
  out.set(ciphertext, NONCE_BYTES);
  return out;
}

/**
 * Unwrap a wrapped MK produced by `wrapMasterKey`.
 * Throws on wrong seed, wrong namespace (AAD mismatch), or tamper.
 */
export async function unwrapMasterKey(
  wrapped: Uint8Array,
  factorSeed: Uint8Array,
  vaultDataId: string,
): Promise<Uint8Array> {
  if (wrapped.length <= NONCE_BYTES) throw new Error('wrapped-mk: too short');
  const nonce = wrapped.slice(0, NONCE_BYTES);
  const ciphertext = wrapped.slice(NONCE_BYTES);
  const key = await deriveWrapKey(factorSeed);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: aadBytes(vaultDataId) },
        key,
        toArrayBuffer(ciphertext),
      ),
    );
  } catch {
    throw new Error('wrapped-mk: decryption failed (wrong seed, namespace, or tamper)');
  }
}
