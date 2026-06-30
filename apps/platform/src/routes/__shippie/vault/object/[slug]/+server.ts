import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv, requireAccount } from '$server/vault/route-helpers';
import { putObject, getObject, deleteObject } from '$server/vault/objects';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';

/** Store ciphertext for this app. `If-Match` header guards against clobbering. */
export const PUT: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });
  const key = await rateKey('put', v.ip, v.authSecret);
  if (!(await checkVaultRateLimit(v.kv, key, 120, 60))) return json({ error: 'rate-limited' }, { status: 429 });
  const ifMatch = event.request.headers.get('If-Match') ?? '*';
  const bytes = new Uint8Array(await event.request.arrayBuffer());
  const result = await putObject(v.db, v.r2, { accountId, appSlug: event.params.slug, bytes, ifMatch });
  if ('tooLarge' in result) return json({ error: 'too-large' }, { status: 413 });
  if ('conflict' in result) return json({ error: 'conflict' }, { status: 409 });
  return json({ contentHash: result.contentHash });
};

/** Fetch this app's ciphertext (204 if none). */
export const GET: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });
  const bytes = await getObject(v.db, v.r2, accountId, event.params.slug);
  if (!bytes) return new Response(null, { status: 204 });
  // Copy into a fresh ArrayBuffer (a clean BodyInit, sidestepping the
  // Uint8Array<ArrayBufferLike> typing).
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return new Response(body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } });
};

/** Delete this app's backup. */
export const DELETE: RequestHandler = async (event) => {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });
  await deleteObject(v.db, v.r2, accountId, event.params.slug);
  return json({ ok: true });
};
