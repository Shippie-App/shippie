/**
 * GET /you/security/verify/status?requestId=<id>
 *
 * Polled by the NEW device to check whether its request has been approved.
 * Once approved, atomically consumes the request (one-time) and mints the
 * shippie_device_verified cookie for this device's session.
 *
 * Returns: { verified: true } (+ sets cookie) or { verified: false }
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleStatus } from '../handle';

export const GET: RequestHandler = async (event) => {
	const { locals, platform, url, cookies } = event;

	const user = locals.user;
	if (!user) return json({ error: 'unauthorized' }, { status: 401 });

	const db = platform?.env?.DB as Parameters<typeof handleStatus>[0]['db'] | undefined;
	if (!db) return json({ error: 'unavailable' }, { status: 503 });

	const authSecret = platform?.env?.AUTH_SECRET;
	const requestId = url.searchParams.get('requestId') ?? '';

	if (!requestId) return json({ verified: false }, { status: 200 });

	const secure = url.protocol === 'https:';
	const result = await handleStatus({ db, user, authSecret, requestId, secure });

	if (result.deviceCookie) {
		const { name, value, attributes } = result.deviceCookie;
		cookies.set(name, value, {
			path: attributes.path,
			httpOnly: attributes.httpOnly,
			sameSite: attributes.sameSite as 'lax' | 'strict' | 'none',
			secure: attributes.secure,
			maxAge: attributes.maxAge,
			...(attributes.domain ? { domain: attributes.domain } : {}),
		});
	}

	return json(result.body, { status: result.status });
};
