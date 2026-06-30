/**
 * requireVerifiedDevice — strict device-cookie gate.
 *
 * Unlike `requireAdmin` (which skips the device gate when recovery_account_id
 * is null), this helper ALWAYS requires a valid device cookie. It is used
 * exclusively on endpoints where the actor MUST already have a verified device
 * (e.g. the approve-another-device flow, where self-approval must be impossible).
 *
 * Throws SvelteKit error(403) if:
 *  - the session has no user, or the user is not admin
 *  - the shippie_device_verified cookie is absent
 *  - the cookie HMAC does not verify against AUTH_SECRET
 *  - the cookie uid does not match the session user id
 *  - the cookie admin_device_version does not match the user's current version
 *
 * Returns void on success.
 */
import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { verifyDeviceMarker, deviceCookieName, DEVICE_COOKIE_NAME } from './device-marker';

export async function requireVerifiedDevice(event: RequestEvent): Promise<void> {
  const { locals, url, cookies, platform } = event;

  if (!locals.user?.isAdmin) {
    throw error(403, 'Forbidden');
  }

  const secure = url.protocol === 'https:';
  const cookieName = deviceCookieName(secure);
  const rawToken =
    cookies.get(cookieName) ?? (secure ? cookies.get(DEVICE_COOKIE_NAME) : null) ?? null;
  const authSecret = (platform?.env as Record<string, unknown> | undefined)?.AUTH_SECRET as
    | string
    | undefined;

  if (!rawToken || !authSecret) {
    throw error(403, 'Device not verified');
  }

  const parsed = await verifyDeviceMarker(rawToken, authSecret);
  const expectedVersion = locals.user.adminDeviceVersion ?? 1;

  if (!parsed || parsed.uid !== locals.user.id || parsed.v !== expectedVersion) {
    throw error(403, 'Device not verified');
  }
}
