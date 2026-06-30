/**
 * POST /you/security/verify/approve
 *
 * Called by an ALREADY-VERIFIED device to approve a new device's request.
 *
 * Anti-self-approval gate: requireVerifiedDevice() is the first thing called.
 * A session without a valid shippie_device_verified cookie is rejected (403)
 * before any DB access.
 *
 * Body: { code: string }
 * Returns: { ok: true } or { error: 'not-found' } / { error: 'device-not-verified' }
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DEVICE_COOKIE_NAME, DEVICE_COOKIE_NAME_SECURE } from '$server/admin/device-marker';
import { handleApprove } from '../handle';

export const POST: RequestHandler = async (event) => {
	const { locals, platform, cookies, url, request } = event;

	const user = locals.user;
	if (!user) return json({ error: 'unauthorized' }, { status: 401 });

	const db = platform?.env?.DB as Parameters<typeof handleApprove>[0]['db'] | undefined;
	if (!db) return json({ error: 'unavailable' }, { status: 503 });

	const authSecret = platform?.env?.AUTH_SECRET;

	// Read the device cookie — presence + validity is checked inside handleApprove
	// (this is the anti-self-approval gate; we don't call requireVerifiedDevice()
	// directly here so that we can return a clean JSON 403 rather than a thrown error).
	const secure = url.protocol === 'https:';
	const cookieName = secure ? DEVICE_COOKIE_NAME_SECURE : DEVICE_COOKIE_NAME;
	const deviceToken =
		cookies.get(cookieName) ?? (secure ? cookies.get(DEVICE_COOKIE_NAME) : null) ?? null;

	const body = (await request.json()) as { code?: string };
	const code = body.code ?? '';

	if (!code) return json({ error: 'bad-request' }, { status: 400 });

	const result = await handleApprove({ db, user, authSecret, code, deviceToken });

	return json(result.body, { status: result.status });
};
