/**
 * Owner-traffic marker — excludes the operator's own visits from analytics.
 *
 * The operator (any admin account) is marked with an HMAC-signed cookie scoped
 * to `.shippie.app`, minted once they load the authed platform (hooks.server.ts).
 * Because it's domain-scoped it rides along to every maker-app subdomain and to
 * the `/__shippie/*` ingest endpoints, where the wrapper runs BEFORE Lucia
 * session validation and has no signed-in-user context. The analytics/beacon/
 * install handlers verify the marker and skip recording.
 *
 * Spoof-resistant: the value is HMAC-SHA256-signed with AUTH_SECRET (the same
 * keying the invite-grant cookies use), so it can't be forged client-side. It is
 * httpOnly (not a client toggle) and survives across the owner's devices/browsers
 * because each admin login on the apex re-mints it. Uses Web Crypto directly
 * (native in Workers + Node) — no JWT dependency to resolve from this package.
 */

const OWNER_COOKIE_SECURE = '__Secure-shippie_owner';
const OWNER_COOKIE_DEV = 'shippie_owner';
/**
 * 14 days. Re-minted on every authed apex load, so a current admin is never
 * inconvenienced — but a DEMOTED account loses analytics-exclusion within the
 * window (verify only checks the signature, not live admin status), instead of
 * keeping it for months.
 */
export const OWNER_TTL_SECONDS = 14 * 24 * 60 * 60;

interface OwnerPayload {
  sub: string;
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
export function ownerCookieName(secure: boolean): string {
  return secure ? OWNER_COOKIE_SECURE : OWNER_COOKIE_DEV;
}

export async function signOwnerMarker(
  userId: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload: OwnerPayload = { sub: userId, exp: nowSeconds + OWNER_TTL_SECONDS };
  const body = b64urlEncodeString(JSON.stringify(payload));
  const sig = await hmac(secret, body);
  return `${body}.${sig}`;
}

export async function verifyOwnerMarker(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ sub: string } | null> {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmac(secret, body);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(b64urlDecodeToString(body)) as Partial<OwnerPayload>;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return null;
    return { sub: payload.sub };
  } catch {
    return null;
  }
}

function readCookie(header: string, name: string): string | null {
  const escaped = name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const match = header.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  return match ? decodeURIComponent(match[1]!) : null;
}

/**
 * True when the request carries a valid owner/operator marker. Accepts either
 * the prod (`__Secure-`) or dev cookie name. Fails closed (returns false) with
 * no secret, no cookie, or an invalid/expired/tampered token.
 */
export async function isOwnerRequest(
  request: Request,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret) return false;
  const header = request.headers.get('cookie');
  if (!header) return false;
  const token = readCookie(header, OWNER_COOKIE_SECURE) ?? readCookie(header, OWNER_COOKIE_DEV);
  if (!token) return false;
  return (await verifyOwnerMarker(token, secret)) !== null;
}
