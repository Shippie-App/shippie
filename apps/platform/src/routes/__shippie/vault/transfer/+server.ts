import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';
import { storeTransfer, isValidEnvelope } from '$server/vault/transfer';

/** Store a sealed recovery-phrase envelope for one-time retrieval (device transfer). */
export const POST: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });

  const body = (await event.request.json()) as { envelope?: unknown };
  if (!isValidEnvelope(body.envelope)) return json({ error: 'bad-request' }, { status: 400 });

  const key = await rateKey('transfer', v.ip, v.authSecret);
  if (!(await checkVaultRateLimit(v.kv, key, 30, 3600))) return json({ error: 'rate-limited' }, { status: 429 });

  const transferId = await storeTransfer(v.db, body.envelope);
  return json({ transferId });
};
