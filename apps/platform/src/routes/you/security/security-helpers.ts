/**
 * Non-route helpers for /you/security owner setup.
 *
 * Extracted from the SvelteKit action so they can be unit-tested independently.
 * SvelteKit +page.server.ts exports only load/actions — helpers live here.
 *
 * linkPhraseToUser:
 *   1. Check whether vault_account_id is already set to a DIFFERENT accountId.
 *      If so, throw 'already_linked' (the UNIQUE index on the column also enforces
 *      this, but the explicit check gives a clean error message).
 *   2. Register the identity in vault_identities (idempotent ON CONFLICT DO NOTHING).
 *   3. UPDATE users SET vault_account_id = ? WHERE id = ?
 *
 * generateAndLinkBackupPhrase:
 *   Same pattern for recovery_account_id.
 */
import type { VaultD1 } from '$lib/server/vault/identity';

/** Minimal D1 surface used by security helpers (subset of D1Database). */
export interface SecurityDb {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<unknown>;
      all<T>(): Promise<{ results: T[] }>;
    };
  };
}

/**
 * Register the identity in vault_identities (idempotent) then link it to
 * users.vault_account_id. Throws 'already_linked' if a DIFFERENT accountId
 * is already set — same accountId is a no-op (idempotent re-link).
 */
export async function linkPhraseToUser(
  db: SecurityDb,
  vaultDb: VaultD1,
  userId: string,
  accountId: string,
  signingPubkey: string,
  encryptionPubkey: string,
): Promise<void> {
  // Check whether vault_account_id is already set to a different value.
  const row = await db
    .prepare('SELECT vault_account_id FROM users WHERE id = ?')
    .bind(userId)
    .first<{ vault_account_id: string | null }>();
  if (row?.vault_account_id && row.vault_account_id !== accountId) {
    throw new Error('already_linked');
  }

  // Register identity — idempotent (ON CONFLICT DO NOTHING).
  await vaultDb
    .prepare(
      'INSERT INTO vault_identities (account_id, signing_pubkey, encryption_pubkey) VALUES (?, ?, ?) ON CONFLICT(account_id) DO NOTHING',
    )
    .bind(accountId, signingPubkey, encryptionPubkey)
    .run();

  // Link to user — simple two-arg bind to match the FakeDb test expectations.
  await db
    .prepare('UPDATE users SET vault_account_id = ? WHERE id = ?')
    .bind(accountId, userId)
    .run();
}

/**
 * Register the backup identity in vault_identities (idempotent) then link it
 * to users.recovery_account_id. Throws 'already_linked' if a DIFFERENT
 * accountId is already set — same accountId is a no-op.
 *
 * Setting recovery_account_id is the "cutover sentinel" that activates the
 * requireAdmin device-cookie gate. This MUST be the last write in the setup
 * sequence so the device cookie is already minted before the gate turns on.
 */
export async function generateAndLinkBackupPhrase(
  db: SecurityDb,
  vaultDb: VaultD1,
  userId: string,
  backupAccountId: string,
  signingPubkey: string,
  encryptionPubkey: string,
): Promise<void> {
  const row = await db
    .prepare('SELECT recovery_account_id FROM users WHERE id = ?')
    .bind(userId)
    .first<{ recovery_account_id: string | null }>();
  if (row?.recovery_account_id && row.recovery_account_id !== backupAccountId) {
    throw new Error('already_linked');
  }

  // Register backup identity — idempotent.
  await vaultDb
    .prepare(
      'INSERT INTO vault_identities (account_id, signing_pubkey, encryption_pubkey) VALUES (?, ?, ?) ON CONFLICT(account_id) DO NOTHING',
    )
    .bind(backupAccountId, signingPubkey, encryptionPubkey)
    .run();

  // Link spare phrase to user.
  await db
    .prepare('UPDATE users SET recovery_account_id = ? WHERE id = ?')
    .bind(backupAccountId, userId)
    .run();
}
