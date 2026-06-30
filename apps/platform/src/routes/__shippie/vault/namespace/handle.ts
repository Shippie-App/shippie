/**
 * Namespace route handlers (non-route module — testable logic).
 * Imported by +server.ts (which may only export HTTP verbs).
 */
import { json } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { vaultEnv, requireAccount, requireNamespaceAccess } from '$server/vault/route-helpers';
import { mintNamespace, putKeyWrap, getKeyWrap } from '$server/vault/namespace';

/**
 * POST /__shippie/vault/namespace
 * Mint (or return) the caller's primary namespace. Idempotent.
 */
export async function handleNamespacePost(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = await mintNamespace(v.db, accountId, 'primary');
  return json({ vaultDataId });
}

/**
 * PUT /__shippie/vault/namespace/wrap
 * Store a wrapped MK for the caller's factor in a namespace they own.
 * Body: { vaultDataId: string, wrappedMk: string, alg: string }
 */
export async function handleWrapPut(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const body = await event.request.json() as { vaultDataId: string; wrappedMk: string; alg: string };
  const { vaultDataId, wrappedMk, alg } = body;

  // Require namespace ownership — caller must be in vault_data_owners
  const authorized = await requireNamespaceAccess(v.db, accountId, vaultDataId);
  if (!authorized) return json({ error: 'forbidden' }, { status: 403 });

  await putKeyWrap(v.db, vaultDataId, accountId, wrappedMk, alg);
  return json({ ok: true });
}

/**
 * GET /__shippie/vault/namespace/wrap
 * Retrieve the caller's wrapped MK for a namespace they own.
 * Namespace identified via X-Vault-Data-Id header.
 */
export async function handleWrapGet(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = event.request.headers.get('x-vault-data-id');
  if (!vaultDataId) return json({ error: 'missing x-vault-data-id header' }, { status: 400 });

  // Require namespace ownership
  const authorized = await requireNamespaceAccess(v.db, accountId, vaultDataId);
  if (!authorized) return json({ error: 'forbidden' }, { status: 403 });

  const row = await getKeyWrap(v.db, vaultDataId, accountId);
  if (!row) return new Response(null, { status: 204 });
  return json({ wrappedMk: row.wrappedMk, alg: row.alg });
}
