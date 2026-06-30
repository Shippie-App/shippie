/**
 * POST /you/security/verify/request
 *
 * Called by the NEW, unverified device's session.
 * Creates a pending device-approval request and returns { requestId, code }.
 * The code is shown to the user on-screen.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleRequest } from '../handle';

export const POST: RequestHandler = async (event) => {
	const { locals, platform } = event;

	const user = locals.user;
	if (!user) return json({ error: 'unauthorized' }, { status: 401 });

	const db = platform?.env?.DB as Parameters<typeof handleRequest>[0]['db'] | undefined;
	if (!db) return json({ error: 'unavailable' }, { status: 503 });

	const authSecret = platform?.env?.AUTH_SECRET;

	const result = await handleRequest({ db, user, authSecret });

	return json(result.body, { status: result.status });
};
