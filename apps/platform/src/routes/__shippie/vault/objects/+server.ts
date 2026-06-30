import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv, requireAccount } from '$server/vault/route-helpers';
import { listObjects } from '$server/vault/objects';

/** List this account's backups (metadata only). */
export const GET: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });
  return json({ objects: await listObjects(v.db, accountId) });
};
