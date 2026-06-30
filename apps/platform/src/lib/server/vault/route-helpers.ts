/**
 * Shared glue for the /__shippie/vault routes: resolve the bindings + client IP
 * from a RequestEvent, and resolve a bearer token → accountId. Kept out of the
 * route files (which may only export HTTP verbs).
 */
import type { RequestEvent } from '@sveltejs/kit';
import type { VaultD1 } from './identity';
import type { VaultR2 } from './objects';
import type { VaultKv } from './auth';
import { authenticateVaultBearer, bearerFromRequest } from './auth';

export interface VaultEnv {
  db: VaultD1;
  r2: VaultR2;
  kv: VaultKv;
  authSecret?: string;
  ip: string;
}

/** Resolve the vault bindings from platform.env, or null if any is missing. */
export function vaultEnv(event: RequestEvent): VaultEnv | null {
  const env = event.platform?.env;
  if (!env?.DB || !env.DOCUMENTS || !env.CACHE) return null;
  let ip = 'unknown';
  try {
    ip = event.getClientAddress();
  } catch {
    ip = event.request.headers.get('cf-connecting-ip') ?? 'unknown';
  }
  return {
    db: env.DB as unknown as VaultD1,
    r2: env.DOCUMENTS as unknown as VaultR2,
    kv: env.CACHE as unknown as VaultKv,
    authSecret: env.AUTH_SECRET,
    ip,
  };
}

/** Resolve the authenticated accountId from the request's bearer token, or null. */
export async function requireAccount(event: RequestEvent, db: VaultD1): Promise<string | null> {
  const token = bearerFromRequest(event.request);
  if (!token) return null;
  const result = await authenticateVaultBearer(db, token);
  return result?.accountId ?? null;
}

/**
 * Returns true iff accountId is registered in vault_data_owners for vaultDataId.
 * Use to gate namespace-scoped reads/writes in route handlers.
 */
export async function requireNamespaceAccess(
  db: VaultD1,
  accountId: string,
  vaultDataId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT role FROM vault_data_owners WHERE vault_data_id = ? AND account_id = ? LIMIT 1')
    .bind(vaultDataId, accountId)
    .first<{ role: string }>();
  return row !== null;
}
