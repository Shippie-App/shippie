/**
 * Testable handler logic for the device-verification flow.
 *
 *   handleRequest  — POST /you/security/verify/request
 *     Called by the NEW, unverified device. Creates a pending device-approval
 *     request and returns { requestId, code }.  The code is displayed on-screen
 *     for the user to share with an already-verified device.
 *
 *   handleApprove  — POST /you/security/verify/approve
 *     Called by an ALREADY-VERIFIED device.  The caller MUST supply a valid
 *     shippie_device_verified token — this is the anti-self-approval gate.
 *     Marks the request approved.
 *
 *   handleStatus   — GET /you/security/verify/status
 *     Polled by the NEW device.  If the request has been approved, atomically
 *     consumes it (one-time) and mints the shippie_device_verified cookie for
 *     this (new) device's session.
 *
 * These functions are pure of SvelteKit — they accept plain objects so
 * vitest can test them without spinning up a server.  The +server.ts files
 * are thin adapters that extract env / cookies and delegate here.
 */
import type { VaultD1 } from '$server/vault/identity';
import type { AppUser } from '$server/auth/lucia';
import {
  createDeviceRequest,
  approveDeviceRequest,
  consumeApprovedRequest,
} from '$server/admin/device-requests';
import {
  signDeviceMarker,
  verifyDeviceMarker,
  deviceCookieName,
  DEVICE_TTL_SECONDS,
} from '$server/admin/device-marker';

// ---------------------------------------------------------------------------
// handleRequest
// ---------------------------------------------------------------------------

export interface HandleRequestParams {
  db: VaultD1;
  user: AppUser;
  authSecret: string | undefined;
  now?: number;
  ttlS?: number;
}

export interface HandleRequestResult {
  status: number;
  body: { requestId: string; code: string; error?: string };
}

export async function handleRequest({
  db,
  user,
  authSecret,
  now = Date.now(),
  ttlS,
}: HandleRequestParams): Promise<HandleRequestResult> {
  if (!authSecret) {
    return { status: 503, body: { requestId: '', code: '', error: 'unavailable' } };
  }
  if (!user.isAdmin) {
    return { status: 403, body: { requestId: '', code: '', error: 'forbidden' } };
  }

  // Generate an opaque new_marker bound to this request.
  // We use the signed marker for the NEW device — it will be returned in
  // handleStatus once the request is approved, and set as the cookie value.
  // We don't yet know the exact moment it will be consumed, so we sign it
  // with the current time; handleStatus re-signs a fresh one at mint time
  // so we just store a placeholder marker here that identifies the request.
  const newMarker = await signDeviceMarker(user.id, user.adminDeviceVersion, authSecret, Math.floor(now / 1000));

  const { requestId, code } = await createDeviceRequest(db, {
    newMarker,
    ...(ttlS !== undefined ? { ttlS } : {}),
    now,
  });

  return { status: 200, body: { requestId, code } };
}

// ---------------------------------------------------------------------------
// handleApprove — P0 anti-self-approval gate
// ---------------------------------------------------------------------------

export interface HandleApproveParams {
  db: VaultD1;
  user: AppUser;
  authSecret: string | undefined;
  code: string;
  /** Raw value of the shippie_device_verified cookie from the caller's request. */
  deviceToken: string | null;
  now?: number;
}

export interface HandleApproveResult {
  status: number;
  body: { ok?: boolean; error?: string };
}

export async function handleApprove({
  db,
  user,
  authSecret,
  code,
  deviceToken,
  now = Date.now(),
}: HandleApproveParams): Promise<HandleApproveResult> {
  if (!authSecret) {
    return { status: 503, body: { error: 'unavailable' } };
  }

  // Anti-self-approval gate: the caller MUST hold a valid device cookie.
  // verifyDeviceMarker returns null for absent/tampered/expired tokens.
  if (!deviceToken) {
    return { status: 403, body: { error: 'device-not-verified' } };
  }

  const parsed = await verifyDeviceMarker(deviceToken, authSecret);
  const expectedVersion = user.adminDeviceVersion ?? 1;

  if (!parsed || parsed.uid !== user.id || parsed.v !== expectedVersion) {
    return { status: 403, body: { error: 'device-not-verified' } };
  }

  const result = await approveDeviceRequest(db, code, now);
  if (!result) {
    return { status: 404, body: { error: 'not-found' } };
  }

  return { status: 200, body: { ok: true } };
}

// ---------------------------------------------------------------------------
// handleStatus
// ---------------------------------------------------------------------------

export interface HandleStatusParams {
  db: VaultD1;
  user: AppUser;
  authSecret: string | undefined;
  requestId: string;
  secure: boolean;
  now?: number;
}

export interface DeviceCookieDescriptor {
  name: string;
  value: string;
  attributes: {
    path: string;
    httpOnly: boolean;
    sameSite: string;
    secure: boolean;
    maxAge: number;
    domain?: string;
  };
}

export interface HandleStatusResult {
  status: number;
  body: { verified: boolean };
  deviceCookie?: DeviceCookieDescriptor;
}

export async function handleStatus({
  db,
  user,
  authSecret,
  requestId,
  secure,
  now = Date.now(),
}: HandleStatusParams): Promise<HandleStatusResult> {
  // consumeApprovedRequest atomically deletes the row if approved (one-time).
  const consumed = await consumeApprovedRequest(db, requestId, now);

  if (!consumed) {
    return { status: 200, body: { verified: false } };
  }

  // The request is approved — mint a fresh device cookie for THIS new device.
  if (!authSecret) {
    return { status: 200, body: { verified: false } };
  }

  const deviceToken = await signDeviceMarker(
    user.id,
    user.adminDeviceVersion,
    authSecret,
    Math.floor(now / 1000),
  );
  const cookieName = deviceCookieName(secure);

  const deviceCookie: DeviceCookieDescriptor = {
    name: cookieName,
    value: deviceToken,
    attributes: {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: DEVICE_TTL_SECONDS,
      ...(secure ? { domain: '.shippie.app' } : {}),
    },
  };

  return { status: 200, body: { verified: true }, deviceCookie };
}
