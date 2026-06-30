/**
 * POST /you/account/delete — irreversible account + data erasure.
 *
 * Requires an authenticated session AND a typed re-confirmation: the body's
 * `confirm` field must match the session user's handle (username) or email.
 * On success it sweeps everything the user owns (apps + drops + collections +
 * submissions across D1/R2/KV, then sessions + the user row) via eraseAccount,
 * invalidates ALL of the user's sessions, clears the cookie, and returns the
 * counts. This is the GDPR right-to-erasure path for the marketplace.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eraseAccount } from '$server/account/erase';

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const user = event.locals.user;
  if (!user) return json({ error: 'unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await event.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 });
  }

  // Re-confirm intent: the typed value must match this user's own handle or
  // email (case-insensitive). This prevents an accidental / CSRF-driven wipe.
  const confirm = typeof body.confirm === 'string' ? body.confirm.trim().toLowerCase() : '';
  const handle = (user.username ?? '').toLowerCase();
  const email = (user.email ?? '').toLowerCase();
  if (!confirm || (confirm !== handle && confirm !== email)) {
    return json(
      { error: 'confirmation_mismatch', reason: 'Type your username or email exactly to confirm.' },
      { status: 400 },
    );
  }

  const counts = await eraseAccount(
    { db: env.DB, r2: env.APPS, kv: env.CACHE },
    user.id,
  );

  // Belt-and-braces: eraseAccount already deletes the `sessions` rows, but
  // invalidate via Lucia too so any in-memory/adapter state is cleared and the
  // current cookie is blanked.
  if (event.locals.lucia) {
    await event.locals.lucia.invalidateUserSessions(user.id).catch(() => {});
    const blank = event.locals.lucia.createBlankSessionCookie();
    event.cookies.set(blank.name, blank.value, { path: '/', ...blank.attributes });
  }

  return json({ ok: true, ...counts }, { status: 200 });
};
