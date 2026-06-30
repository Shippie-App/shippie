import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { consumeTransfer } from '$server/vault/transfer';

/** Retrieve and delete a sealed transfer envelope (one-time). */
export const GET: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });

  const envelope = await consumeTransfer(v.db, event.params.id);
  if (!envelope) return json({ error: 'gone' }, { status: 404 });
  return json({ envelope });
};
