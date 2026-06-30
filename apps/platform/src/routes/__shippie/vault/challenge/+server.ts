import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { issueChallenge } from '$server/vault/auth';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';

/** Hand out a single-use nonce for an accountId to sign. */
export const POST: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const body = (await event.request.json()) as { accountId?: string };
  if (!body.accountId) return json({ error: 'bad-request' }, { status: 400 });
  const key = await rateKey('challenge', v.ip, v.authSecret);
  if (!(await checkVaultRateLimit(v.kv, key, 60, 60))) return json({ error: 'rate-limited' }, { status: 429 });
  const { nonce } = await issueChallenge(v.kv, body.accountId);
  return json({ nonce });
};
