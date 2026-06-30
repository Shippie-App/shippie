/**
 * Device-verified cookie — 2nd factor for admin access.
 *
 * HMAC-signed with AUTH_SECRET (same algorithm as owner-marker.ts).
 * Payload carries uid (user id) and v (admin_device_version) so a version
 * bump in users.admin_device_version immediately invalidates all cookies
 * without touching the cookie store.
 *
 * Cookie name mirrors the owner-marker naming convention:
 *   prod (https): __Secure-shippie_device_verified
 *   dev  (http):  shippie_device_verified
 */

export const DEVICE_COOKIE_NAME = 'shippie_device_verified';
export const DEVICE_COOKIE_NAME_SECURE = '__Secure-shippie_device_verified';

/**
 * 30 days. Re-minted on each authed admin load, so a current admin is never
 * inconvenienced — bumping admin_device_version in the users table immediately
 * invalidates all issued cookies without touching the cookie store itself.
 */
export const DEVICE_TTL_SECONDS = 30 * 24 * 60 * 60;

interface DevicePayload {
  uid: string;
  v: number;
  exp: number; // epoch seconds
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlEncodeString(s: string): string {
  return b64urlEncode(new TextEncoder().encode(s));
}

function b64urlDecodeToString(s: string): string {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return b64urlEncode(new Uint8Array(sig));
}

/** Length-safe constant-time string compare. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Prod requires the un-forgeable `__Secure-` prefix; dev http can't use it. */
export function deviceCookieName(secure: boolean): string {
  return secure ? DEVICE_COOKIE_NAME_SECURE : DEVICE_COOKIE_NAME;
}

export async function signDeviceMarker(
  userId: string,
  version: number,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload: DevicePayload = { uid: userId, v: version, exp: nowSeconds + DEVICE_TTL_SECONDS };
  const body = b64urlEncodeString(JSON.stringify(payload));
  const sig = await hmac(secret, body);
  return `${body}.${sig}`;
}

export async function verifyDeviceMarker(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ uid: string; v: number } | null> {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmac(secret, body);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(b64urlDecodeToString(body)) as Partial<DevicePayload>;
    if (typeof payload.uid !== 'string' || !payload.uid) return null;
    if (typeof payload.v !== 'number') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return null;
    return { uid: payload.uid, v: payload.v };
  } catch {
    return null;
  }
}
