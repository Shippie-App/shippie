/**
 * Vault erase operations.
 *
 * Two separate erase semantics (Phase 3b):
 *
 *   revokeFactorAccess(db, vaultDataId, accountId)
 *     — Remove one factor's vault_key_wraps + vault_data_owners rows ONLY.
 *       The namespace data (R2 objects) and other factors remain intact.
 *       Use when rotating a backup phrase or decommissioning a factor.
 *
 *   eraseNamespace(db, r2, vaultDataId)  [re-exported from namespace.ts]
 *     — Delete all objects + all owner/wrap rows for the namespace.
 *       The "delete my data" path; use only on explicit user request.
 *
 * Legacy:
 *   eraseAccount(db, r2, accountId)
 *     — Erase by account_id (legacy v2 path / account-erasure callers).
 *       Keeps working unchanged; multi-factor erase must use revokeFactorAccess
 *       or eraseNamespace instead.
 */
import type { VaultD1 } from './identity';
import type { VaultR2 } from './objects';

/**
 * Revoke a single factor's access to a namespace.
 * Drops only that factor's vault_key_wraps + vault_data_owners rows.
 * Objects and other factors are NOT affected.
 */
export async function revokeFactorAccess(
  db: VaultD1,
  vaultDataId: string,
  accountId: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM vault_key_wraps WHERE vault_data_id = ? AND account_id = ?')
    .bind(vaultDataId, accountId)
    .run();
  await db
    .prepare('DELETE FROM vault_data_owners WHERE vault_data_id = ? AND account_id = ?')
    .bind(vaultDataId, accountId)
    .run();
}

// Full namespace erase (data + all factor rows) — see namespace.ts for implementation.
export { eraseNamespace } from './namespace';

/**
 * Erase a vault account by account_id (legacy v2 path).
 * Removes all R2 objects, D1 object rows, sessions, and the identity row.
 * For multi-factor namespaces, use revokeFactorAccess / eraseNamespace instead.
 *
 * @deprecated for new namespace-aware code; kept for account-erasure callers.
 */
export async function eraseAccount(db: VaultD1, r2: VaultR2, accountId: string): Promise<void> {
  const { objects } = await r2.list({ prefix: `vault/${accountId}/` });
  for (const o of objects) await r2.delete(o.key);
  await db.prepare('DELETE FROM vault_objects WHERE account_id = ?').bind(accountId).run();
  await db.prepare('DELETE FROM vault_sessions WHERE account_id = ?').bind(accountId).run();
  await db.prepare('DELETE FROM vault_identities WHERE account_id = ?').bind(accountId).run();
}
