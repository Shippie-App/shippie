/**
 * Namespace-scoped route handlers (non-route module — testable logic).
 * Three route surfaces:
 *
 *   GET/PUT /__shippie/vault/namespace/[id]/object/[slug]  — namespace-keyed objects
 *   PUT     /__shippie/vault/namespace/[id]/factor/[accountId]  — add a factor wrap
 *   DELETE  /__shippie/vault/namespace/[id]/wrap  — revoke caller's factor access
 *
 * All routes:
 *   1. vaultEnv() — resolve bindings, 503 if missing
 *   2. requireAccount() — bearer token auth, 401 if missing
 *   3. requireNamespaceAccess() — caller must be in vault_data_owners for params.id, 403 if not
 */
import { json } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { vaultEnv, requireAccount, requireNamespaceAccess } from '$server/vault/route-helpers';
import { getObject, putObject } from '$server/vault/objects';
import { addFactorToNamespace, putKeyWrap } from '$server/vault/namespace';
import { revokeFactorAccess } from '$server/vault/erase';

// ── Object routes ──────────────────────────────────────────────────────────────

/**
 * GET /__shippie/vault/namespace/[id]/object/[slug]
 * Returns null (404) if caller is not a namespace member (403), or object missing.
 * Client: getObjectNs() — expects 204/404 → null, 200 → ArrayBuffer.
 */
export async function handleNsObjectGet(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = event.params.id!;
  const authorized = await requireNamespaceAccess(v.db, accountId, vaultDataId);
  if (!authorized) return json({ error: 'forbidden' }, { status: 403 });

  const appSlug = event.params.slug!;
  const bytes = await getObject(v.db, v.r2, accountId, appSlug, vaultDataId);
  if (!bytes) return new Response(null, { status: 404 });

  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return new Response(body, {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
  });
}

/**
 * PUT /__shippie/vault/namespace/[id]/object/[slug]
 * Body: raw bytes (application/octet-stream). If-Match header for optimistic concurrency.
 * Client: putObjectNs() — expects 409 → conflict, 200 → { contentHash }.
 */
export async function handleNsObjectPut(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = event.params.id!;
  const authorized = await requireNamespaceAccess(v.db, accountId, vaultDataId);
  if (!authorized) return json({ error: 'forbidden' }, { status: 403 });

  const appSlug = event.params.slug!;
  const ifMatch = event.request.headers.get('If-Match') ?? '*';
  const bytes = new Uint8Array(await event.request.arrayBuffer());

  const result = await putObject(v.db, v.r2, {
    accountId,
    appSlug,
    bytes,
    ifMatch,
    vaultDataId,
  });

  if ('tooLarge' in result) return json({ error: 'too-large' }, { status: 413 });
  if ('conflict' in result) return json({ error: 'conflict' }, { status: 409 });
  return json({ contentHash: result.contentHash });
}

// ── Factor route ───────────────────────────────────────────────────────────────

/**
 * PUT /__shippie/vault/namespace/[id]/factor/[accountId]
 * Registers a new factor (target accountId) as an owner of the namespace, then
 * stores the wrapped MK for that factor.
 * Body: { wrappedMk: string, alg: string, role?: 'primary' | 'backup' }
 * Client: addFactorWrap() — expects 200/2xx.
 *
 * Auth: CALLER must own the namespace (not the target account).
 */
export async function handleNsFactorPut(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const callerAccountId = await requireAccount(event, v.db);
  if (!callerAccountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = event.params.id!;
  const authorized = await requireNamespaceAccess(v.db, callerAccountId, vaultDataId);
  if (!authorized) return json({ error: 'forbidden' }, { status: 403 });

  const targetAccountId = event.params.accountId!;
  const body = (await event.request.json()) as { wrappedMk: string; alg: string; role?: 'primary' | 'backup' };
  const { wrappedMk, alg, role = 'backup' } = body;

  await addFactorToNamespace(v.db, vaultDataId, targetAccountId, role);
  await putKeyWrap(v.db, vaultDataId, targetAccountId, wrappedMk, alg);

  return new Response(null, { status: 204 });
}

// ── Revoke-factor route ────────────────────────────────────────────────────────

/**
 * DELETE /__shippie/vault/namespace/[id]/wrap
 * Revokes the CALLER's factor access (wrap + owner rows) from the namespace.
 * The namespace objects and other factors are NOT affected.
 * Client: deleteFactorWrap() — expects 204.
 */
export async function handleNsWrapDelete(event: RequestEvent): Promise<Response> {
  const v = vaultEnv(event);
  if (!v) return json({ error: 'unavailable' }, { status: 503 });
  const accountId = await requireAccount(event, v.db);
  if (!accountId) return json({ error: 'unauthorized' }, { status: 401 });

  const vaultDataId = event.params.id!;
  // Note: we call revokeFactorAccess unconditionally (idempotent even if not an owner).
  await revokeFactorAccess(v.db, vaultDataId, accountId);
  return new Response(null, { status: 204 });
}
