/**
 * Deterministic P-256 keys from a 32-byte HKDF output.
 *
 * Web Crypto cannot import a raw private scalar, so we use the audited
 * `@noble/curves` ONLY to compute the public point from the scalar, then build a
 * JWK and import it into Web Crypto — so every sign/verify/derive operation runs
 * through `crypto.subtle` in the same format the server (Web Crypto) verifies,
 * loyal to `sealed-collection-client.ts`.
 */
import { p256 } from '@noble/curves/p256';
import { b64url, toArrayBuffer } from './crypto-utils';

function bigintTo32(n: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

/** Map an arbitrary 32-byte value into a valid private scalar `1 ≤ d < n`. */
function scalarFromBytes(bytes: Uint8Array): Uint8Array {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  const order = p256.CURVE.n;
  const d = (n % (order - 1n)) + 1n; // 1 ≤ d ≤ n-1
  return bigintTo32(d);
}

export interface P256Key {
  /** Private JWK (`{kty,crv,d,x,y}`) for Web Crypto import. */
  jwk: JsonWebKey;
  /** Uncompressed public point `0x04 || x || y` (65 bytes). */
  publicRaw: Uint8Array;
}

/** Deterministically derive a P-256 keypair from a 32-byte seed value. */
export function scalarToP256Jwk(scalar32: Uint8Array): P256Key {
  const priv = scalarFromBytes(scalar32);
  const publicRaw = p256.getPublicKey(priv, false); // 65 bytes, uncompressed
  const x = publicRaw.slice(1, 33);
  const y = publicRaw.slice(33, 65);
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    d: b64url(priv),
    x: b64url(x),
    y: b64url(y),
    ext: true,
  };
  return { jwk, publicRaw };
}

export const importEcdsaPrivate = (jwk: JsonWebKey): Promise<CryptoKey> =>
  crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

export const importEcdsaPublicRaw = (raw: Uint8Array): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);

export const importEcdhPrivate = (jwk: JsonWebKey): Promise<CryptoKey> =>
  crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, d: jwk.d, x: jwk.x, y: jwk.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);

export const importEcdhPublicRaw = (raw: Uint8Array): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
