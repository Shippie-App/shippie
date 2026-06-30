/**
 * Small, dependency-free crypto helpers built on Web Crypto (`crypto.subtle`).
 *
 * These mirror the self-contained helpers Shippie already uses in
 * `sealed-collection-client.ts` and `local-db/backup.ts` — base64url, random
 * bytes, SHA-256, HKDF-SHA256, and a constant-time compare — consolidated here
 * so the vault package (and, later, the other sealed surfaces) share one copy.
 */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const B64_LUT = /* @__PURE__ */ (() => {
  const lut = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) lut[B64.charCodeAt(i)] = i;
  return lut;
})();

/** Encode bytes as unpadded base64url (no `+`, `/`, or `=`). */
export function b64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    if (b === undefined) break;
    out += B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    if (c === undefined) break;
    out += B64[c & 63]!;
  }
  return out;
}

/** Decode unpadded base64url back to bytes (ignores stray non-alphabet chars). */
export function unb64url(s: string): Uint8Array {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = B64_LUT[s.charCodeAt(i)]!;
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

/** UTF-8 encode a string. */
export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/**
 * Copy bytes into a fresh `ArrayBuffer`. `crypto.subtle` parameters are typed
 * `BufferSource`, and `@types/node`'s `Uint8Array<ArrayBufferLike>` isn't
 * assignable to it (a known TS/lib.dom mismatch). Wrapping sidesteps it — the
 * same pattern as `local-db/backup.ts` `toArrayBuffer`.
 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

/** Cryptographically-random bytes. */
export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** SHA-256 of the input bytes. */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes)));
}

/** HKDF-SHA256 — derive `len` bytes from `ikm` with the given `salt` + `info`. */
export async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: string, len: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: toArrayBuffer(salt), info: toArrayBuffer(utf8(info)) },
    key,
    len * 8,
  );
  return new Uint8Array(bits);
}

/** Constant-time equality for two byte arrays. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}
