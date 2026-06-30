import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv, requireAccount } from '$server/vault/route-helpers';
import { registerIdentity } from '$server/vault/identity';
import { eraseAccount } from '$server/vault/erase';

/** Register (or re-register, idempotent) an anonymous vault identity. */
export const POST: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const body = (await event.request.json()) as { signingPubkey?: string; encryptionPubkey?: string; sig?: string };
  if (!body.signingPubkey || !body.encryptionPubkey || !body.sig) {
    return json({ error: 'bad-request' }, { status: 400 });
  }
  const result = await registerIdentity(v.db, {
    signingPubkey: body.signingPubkey,
    encryptionPubkey: body.encryptionPubkey,
    sig: body.sig,
  });
  if ('error' in result) return json({ error: result.error }, { status: 400 });
  return json({ accountId: result.accountId });
};

/** Erase the entire account (all objects, sessions, identity). */
export const DELETE: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });
  await eraseAccount(v.db, v.r2, accountId);
  return json({ ok: true });
};
