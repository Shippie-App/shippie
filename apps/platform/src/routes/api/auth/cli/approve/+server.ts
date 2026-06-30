/**
 * POST /api/auth/cli/approve
 *
 * Bind a user_code to the currently signed-in user. Auth via Lucia session
 * cookie — the activation page lives at /auth/cli/activate and POSTs here.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { approveDeviceCode } from '$server/auth/cli-auth';
import { checkDeviceCodeRateLimit, rateLimitedResponse } from '$server/auth/rate-limit';

export const POST: RequestHandler = async ({ request, platform, locals }) => {
  if (!platform?.env.DB) throw error(500, 'Database unavailable.');
  if (!locals.user) {
    return json({ error: 'unauthenticated' }, { status: 401 });
  }

  // Throttle user_code guessing — approve looks a pending code up by the
  // short human-typed user_code, so it's the brute-force-sensitive endpoint.
  const limit = await checkDeviceCodeRateLimit({ db: platform.env.DB, request, action: 'approve' });
  if (!limit.ok) return rateLimitedResponse(limit);

  const body = (await request.json().catch(() => ({}))) as { user_code?: unknown };
  if (typeof body.user_code !== 'string' || body.user_code.length < 1) {
    return json({ error: 'user_code required' }, { status: 400 });
  }

  const result = await approveDeviceCode({
    userCode: body.user_code.trim().toUpperCase(),
    userId: locals.user.id,
    db: platform.env.DB,
  });

  if (!result.ok) {
    return json({ error: result.reason }, { status: 400 });
  }

  return json({ ok: true, client_name: result.clientName });
};
