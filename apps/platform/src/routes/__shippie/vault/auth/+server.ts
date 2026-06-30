import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { verifyAuth } from '$server/vault/auth';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';

/** Verify a signature over the nonce → mint a bearer session token (once). */
export const POST: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const body = (await event.request.json()) as { accountId?: string; nonce?: string; sig?: string };
  if (!body.accountId || !body.nonce || !body.sig) return json({ error: 'bad-request' }, { status: 400 });
  const key = await rateKey('auth', v.ip, v.authSecret);
  if (!(await checkVaultRateLimit(v.kv, key, 60, 60))) return json({ error: 'rate-limited' }, { status: 429 });
  const result = await verifyAuth(v.db, v.kv, { accountId: body.accountId, nonce: body.nonce, sig: body.sig });
  if ('error' in result) return json({ error: result.error }, { status: 401 });
  return json({ token: result.token });
};
