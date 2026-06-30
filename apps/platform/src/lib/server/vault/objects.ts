/**
 * Vault object store: opaque ciphertext in R2, thin metadata in D1. Last-write
 * wins guarded by an `If-Match` content hash so a stale device can't clobber a
 * newer backup. The server never inspects or decrypts the bytes.
 *
 * Phase 3b: objects can be keyed by vault_data_id (namespace-keyed) instead of
 * account_id (legacy). getObject enforces namespace-auth when vaultDataId is given,
 * and falls back to the legacy account_id path if the namespace object is absent.
 * Legacy account-keyed objects are NEVER deleted (B1 lazy-migration policy).
 */
import type { VaultD1 } from './identity';
import { b64url, sha256Bytes } from './crypto';

export interface VaultR2 {
  put(key: string, value: ArrayBuffer | Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<unknown>;
  list(opts: { prefix: string }): Promise<{ objects: { key: string }[] }>;
}

export const MAX_VAULT_OBJECT_BYTES = 5 * 1024 * 1024; // 5 MB / app

/** R2 object key: vault/<namespace>/<appSlug>. Namespace = vaultDataId or accountId. */
function objectKey(namespace: string, appSlug: string): string {
  return `vault/${namespace}/${appSlug}`;
}

export interface ObjectMeta {
  app_slug: string;
  size: number;
  content_hash: string;
  updated_at: string;
}

export type PutResult = { contentHash: string } | { conflict: true } | { tooLarge: true };

/**
 * Store ciphertext for (accountId, appSlug). `ifMatch` is the client's view of
 * the current content hash ('*' = first write / force). A mismatch → conflict.
 *
 * When `vaultDataId` is provided, the R2 object is stored under `vault/<vaultDataId>/<appSlug>`
 * (namespace-keyed). The legacy `vault/<accountId>/<appSlug>` path is NOT written.
 * When `vaultDataId` is absent, the legacy `vault/<accountId>/<appSlug>` path is used.
 */
export async function putObject(
  db: VaultD1,
  r2: VaultR2,
  args: { accountId: string; appSlug: string; bytes: Uint8Array; ifMatch: string; vaultDataId?: string },
): Promise<PutResult> {
  if (args.bytes.byteLength > MAX_VAULT_OBJECT_BYTES) return { tooLarge: true };

  const existing = await db
    .prepare('SELECT content_hash FROM vault_objects WHERE account_id = ? AND app_slug = ?')
    .bind(args.accountId, args.appSlug)
    .first<{ content_hash: string }>();
  if (args.ifMatch !== '*' && existing && args.ifMatch !== existing.content_hash) {
    return { conflict: true };
  }
  // First-write guard: if no row exists yet, the client must send '*'.
  if (!existing && args.ifMatch !== '*') return { conflict: true };

  const namespace = args.vaultDataId ?? args.accountId;
  const contentHash = b64url(await sha256Bytes(args.bytes));
  await r2.put(objectKey(namespace, args.appSlug), args.bytes);
  await db
    .prepare(
      `INSERT INTO vault_objects (account_id, app_slug, size, content_hash, schema_version, prev_content_hash, vault_data_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(account_id, app_slug) DO UPDATE SET
         size = excluded.size, content_hash = excluded.content_hash,
         schema_version = excluded.schema_version, prev_content_hash = excluded.prev_content_hash,
         vault_data_id = excluded.vault_data_id, updated_at = excluded.updated_at`,
    )
    .bind(args.accountId, args.appSlug, args.bytes.byteLength, contentHash, 2, existing?.content_hash ?? null, args.vaultDataId ?? null)
    .run();
  return { contentHash };
}

/**
 * Fetch ciphertext. When `vaultDataId` is provided:
 *   1. Enforces namespace-auth: accountId must be in vault_data_owners for that namespace.
 *      Returns null (unauthorized) if not.
 *   2. Tries the namespace-keyed R2 path first (`vault/<vaultDataId>/<appSlug>`).
 *   3. Falls back to the legacy account-keyed path (`vault/<accountId>/<appSlug>`) if
 *      the namespace object is absent (lazy-migration: object not yet re-keyed).
 *
 * When `vaultDataId` is absent, reads the legacy account-keyed path directly (v2 compat).
 */
export async function getObject(
  db: VaultD1,
  r2: VaultR2,
  accountId: string,
  appSlug: string,
  vaultDataId?: string,
): Promise<Uint8Array | null> {
  if (vaultDataId) {
    // Namespace-auth check: caller must be registered in vault_data_owners
    const owner = await db
      .prepare('SELECT role FROM vault_data_owners WHERE vault_data_id = ? AND account_id = ? LIMIT 1')
      .bind(vaultDataId, accountId)
      .first<{ role: string }>();
    if (!owner) return null; // Not authorized

    // Try namespace-keyed path first
    const obj = await r2.get(objectKey(vaultDataId, appSlug));
    if (obj) return new Uint8Array(await obj.arrayBuffer());

    // Lazy fallback: namespace object not yet written → try legacy account path
    const legacyObj = await r2.get(objectKey(accountId, appSlug));
    if (!legacyObj) return null;
    return new Uint8Array(await legacyObj.arrayBuffer());
  }

  // Legacy (v2) path: read directly from account-keyed R2
  const obj = await r2.get(objectKey(accountId, appSlug));
  if (!obj) return null;
  return new Uint8Array(await obj.arrayBuffer());
}

export async function listObjects(db: VaultD1, accountId: string): Promise<ObjectMeta[]> {
  const { results } = await db
    .prepare('SELECT app_slug, size, content_hash, updated_at FROM vault_objects WHERE account_id = ?')
    .bind(accountId)
    .all<ObjectMeta>();
  return results;
}

export async function deleteObject(db: VaultD1, r2: VaultR2, accountId: string, appSlug: string): Promise<void> {
  await r2.delete(objectKey(accountId, appSlug));
  await db.prepare('DELETE FROM vault_objects WHERE account_id = ? AND app_slug = ?').bind(accountId, appSlug).run();
}
