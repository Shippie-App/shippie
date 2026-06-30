/**
 * Vault namespace operations.
 *
 * A "namespace" is a stable vault_data_id that decouples data from identity:
 * multiple factors (primary phrase, backup phrase) can all access the same
 * namespace by holding their own AES-GCM-wrapped copy of the namespace MK.
 *
 * Tables used (Phase 3b):
 *   vault_data_owners(vault_data_id, account_id, role)  — who may access a namespace
 *   vault_key_wraps(vault_data_id, account_id, wrapped_mk, alg)  — per-factor wrapped MK
 *
 * PII-free invariant: no email, name, IP, or human label in any of these tables.
 */
import type { VaultD1 } from './identity';
import type { VaultR2 } from './objects';

/**
 * Get or create the primary-role namespace for an account.
 * Idempotent: if the account already has a primary namespace, returns its vault_data_id.
 * Returns the vault_data_id string directly.
 */
export async function mintNamespace(
  db: VaultD1,
  accountId: string,
  role: 'primary' | 'backup' = 'primary',
): Promise<string> {
  // Check if this account already owns a namespace with this role
  const existing = await db
    .prepare('SELECT vault_data_id FROM vault_data_owners WHERE account_id = ? AND role = ? LIMIT 1')
    .bind(accountId, role)
    .first<{ vault_data_id: string }>();
  if (existing) return existing.vault_data_id;

  // Mint a new UUID as the stable namespace identifier
  const vaultDataId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO vault_data_owners (vault_data_id, account_id, role)
       VALUES (?, ?, ?)
       ON CONFLICT(vault_data_id, account_id) DO NOTHING`,
    )
    .bind(vaultDataId, accountId, role)
    .run();
  return vaultDataId;
}

/**
 * Register an additional factor (account_id) as an owner of an existing namespace.
 * Does NOT store the wrapped MK — call putKeyWrap separately.
 */
export async function addFactorToNamespace(
  db: VaultD1,
  vaultDataId: string,
  accountId: string,
  role: 'primary' | 'backup',
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO vault_data_owners (vault_data_id, account_id, role)
       VALUES (?, ?, ?)
       ON CONFLICT(vault_data_id, account_id) DO UPDATE SET role = excluded.role`,
    )
    .bind(vaultDataId, accountId, role)
    .run();
}

/**
 * List all namespaces (and roles) the account belongs to.
 */
export async function getNamespacesForAccount(
  db: VaultD1,
  accountId: string,
): Promise<{ vaultDataId: string; role: string }[]> {
  const { results } = await db
    .prepare('SELECT vault_data_id, role FROM vault_data_owners WHERE account_id = ?')
    .bind(accountId)
    .all<{ vault_data_id: string; role: string }>();
  return results.map((r) => ({ vaultDataId: r.vault_data_id, role: r.role }));
}

/**
 * Store or update a factor's wrapped MK for a namespace.
 * Idempotent (upserts). The server is key-blind — wrappedMk is opaque ciphertext.
 */
export async function putKeyWrap(
  db: VaultD1,
  vaultDataId: string,
  accountId: string,
  wrappedMk: string,
  alg: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO vault_key_wraps (vault_data_id, account_id, wrapped_mk, alg)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(vault_data_id, account_id) DO UPDATE SET
         wrapped_mk = excluded.wrapped_mk, alg = excluded.alg`,
    )
    .bind(vaultDataId, accountId, wrappedMk, alg)
    .run();
}

/**
 * Retrieve the wrapped MK for a specific factor in a namespace.
 * Returns null if not found.
 */
export async function getKeyWrap(
  db: VaultD1,
  vaultDataId: string,
  accountId: string,
): Promise<{ wrappedMk: string; alg: string } | null> {
  const row = await db
    .prepare('SELECT wrapped_mk, alg FROM vault_key_wraps WHERE vault_data_id = ? AND account_id = ?')
    .bind(vaultDataId, accountId)
    .first<{ wrapped_mk: string; alg: string }>();
  if (!row) return null;
  return { wrappedMk: row.wrapped_mk, alg: row.alg };
}

/**
 * Revoke a single factor's access to a namespace.
 * Deletes only that factor's vault_key_wraps + vault_data_owners rows.
 * The namespace data (R2 objects) and other factors are NOT affected.
 *
 * Use this when rotating a backup phrase or decommissioning a factor.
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

/**
 * Erase an entire namespace: deletes all R2 objects under vault/<vaultDataId>/,
 * all vault_objects rows keyed to this namespace, all wrap rows, and all owner rows.
 *
 * This is the "delete my data" path. Use only on explicit user request.
 * For single-factor revoke without data loss, use revokeFactorAccess instead.
 */
export async function eraseNamespace(db: VaultD1, r2: VaultR2, vaultDataId: string): Promise<void> {
  // Delete all R2 objects under this namespace prefix
  const { objects } = await r2.list({ prefix: `vault/${vaultDataId}/` });
  for (const o of objects) await r2.delete(o.key);

  // Delete D1 object metadata rows for this namespace
  await db.prepare('DELETE FROM vault_objects WHERE vault_data_id = ?').bind(vaultDataId).run();

  // Delete wrap and owner rows for all factors
  await db.prepare('DELETE FROM vault_key_wraps WHERE vault_data_id = ?').bind(vaultDataId).run();
  await db.prepare('DELETE FROM vault_data_owners WHERE vault_data_id = ?').bind(vaultDataId).run();
}
