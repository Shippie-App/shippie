/**
 * Admin auth gate.
 *
 * Three layers:
 *  1. Not signed in → 303 to /auth/login with return_to so post-login
 *     drops them where they were headed.
 *  2. Signed in but not an admin → 404. We deliberately mask the
 *     existence of the admin surface; a 403 would be a confirmation
 *     that "/admin/*" exists.
 *  3. Admin with recovery_account_id set → must also carry a valid
 *     shippie_device_verified cookie whose uid matches the user id and
 *     whose embedded admin_device_version matches the user's current
 *     admin_device_version. Missing or stale → 303 to /you/security/verify.
 *
 * Admins whose recovery_account_id is explicitly NULL are sent to
 * /you/security before entering /admin. The setup route itself is allowed
 * through so the owner can create the recovery phrase and first verified-device
 * cookie without getting locked out.
 *
 * ASYNC: device-cookie verification (verifyDeviceMarker) is async.
 * Every call site under routes/admin/ MUST await this function.
 *
 * Used by:
 *  - +layout.server.ts loaders (whole admin surface)
 *  - form action handlers (re-check, since SvelteKit actions don't
 *    inherit a parent load's gate the same way pages do)
 */
import { error, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import {
  verifyDeviceMarker,
  signDeviceMarker,
  deviceCookieName,
  DEVICE_COOKIE_NAME,
  DEVICE_TTL_SECONDS,
} from './device-marker';

export interface AdminUser {
  id: string;
  /** Nullable: Phase 1 made users.email nullable; admin display must handle null. */
  email: string | null;
  username: string | null;
  displayName: string | null;
  isAdmin: true;
}

/**
 * Throws redirect(303) if not signed in, error(404) if signed in but
 * not admin, redirect(303, /you/security) if admin setup is incomplete,
 * redirect(303, /you/security/verify) if admin but device unverified.
 * Returns the (narrowed) AdminUser on success.
 *
 * ASYNC: device-cookie verification (verifyDeviceMarker) is async.
 * Every call site under routes/admin/ MUST await this function.
 */
export async function requireAdmin(event: RequestEvent): Promise<AdminUser> {
  const { locals, url, cookies, platform } = event;

  if (!locals.user) {
    throw redirect(303, `/auth/login?return_to=${encodeURIComponent(url.pathname + url.search)}`);
  }
  if (!locals.user.isAdmin) {
    throw error(404, 'Not found');
  }

  const hasRecoveryAccountId = Object.prototype.hasOwnProperty.call(locals.user, 'recoveryAccountId');
  const recoveryAccountId = hasRecoveryAccountId ? (locals.user.recoveryAccountId ?? null) : undefined;
  if (recoveryAccountId === null && !url.pathname.startsWith('/you/security')) {
    throw redirect(303, '/you/security');
  }

  if (recoveryAccountId !== undefined && recoveryAccountId !== null) {
    const secure = url.protocol === 'https:';
    const cookieName = deviceCookieName(secure);
    // Also check the plain name in case the session crossed from http→https (dev→prod).
    const rawToken = cookies.get(cookieName) ?? (secure ? cookies.get(DEVICE_COOKIE_NAME) : null) ?? null;
    const authSecret = (platform?.env as Record<string, unknown> | undefined)?.AUTH_SECRET as string | undefined;

    let verified = false;
    if (rawToken && authSecret) {
      const parsed = await verifyDeviceMarker(rawToken, authSecret);
      const expectedVersion = locals.user.adminDeviceVersion ?? 1;
      if (parsed && parsed.uid === locals.user.id && parsed.v === expectedVersion) {
        verified = true;
        const refreshedToken = await signDeviceMarker(locals.user.id, expectedVersion, authSecret);
        cookies.set(cookieName, refreshedToken, {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure,
          maxAge: DEVICE_TTL_SECONDS,
          ...(secure ? { domain: '.shippie.app' } : {}),
        });
      }
    }

    if (!verified) {
      throw redirect(303, '/you/security/verify');
    }
  }

  return {
    id: locals.user.id,
    email: locals.user.email,
    username: locals.user.username,
    displayName: locals.user.displayName,
    isAdmin: true,
  };
}
