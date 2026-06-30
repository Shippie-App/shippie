import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { bearerFromRequest, revokeSession } from '$server/vault/auth';

/** Revoke the current bearer session (sign out). */
export const DELETE: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const token = bearerFromRequest(event.request);
  if (token) await revokeSession(v.db, token);
  return json({ ok: true });
};
