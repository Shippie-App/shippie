/**
 * Server-side vault crypto. Deliberately self-contained Web Crypto (no @noble /
 * @scure on the Worker) — the server only ever verifies signatures over public
 * keys and hashes. The base64url alphabet is byte-identical to @shippie/vault's
 * `crypto-utils` so `accountId` matches what the client computed (parity test in
 * identity.test.ts).
 */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LUT = (() => {
  const lut = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) lut[B64.charCodeAt(i)] = i;
  return lut;
})();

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

function toAb(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', toAb(bytes)));
}

/** SHA-256 hex — used for hashing session tokens at rest. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const hash = await sha256Bytes(bytes);
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `accountId = b64url(sha256(signing public key bytes))` — matches the client. */
export async function accountIdFor(signingPubkeyB64: string): Promise<string> {
  return b64url(await sha256Bytes(unb64url(signingPubkeyB64)));
}

/** Verify an ECDSA P-256 (SHA-256) signature over `message` by `signingPubkeyB64`. */
export async function verifySignature(signingPubkeyB64: string, message: string, sigB64: string): Promise<boolean> {
  try {
    const pub = await crypto.subtle.importKey(
      'raw',
      toAb(unb64url(signingPubkeyB64)),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pub,
      toAb(unb64url(sigB64)),
      toAb(new TextEncoder().encode(message)),
    );
  } catch {
    return false;
  }
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
