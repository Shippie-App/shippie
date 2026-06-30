/**
 * Helpers for phrase-based (vault identity) shell authentication.
 *
 * Two thin wrappers over D1 so the phrase-auth route can look up or create
 * anonymous users without touching Lucia directly — isolated here for
 * testability with a plain fake-D1 (no full Lucia setup needed).
 *
 * Spec v6 §Phase-1: findUserByVaultAccount looks up users.vault_account_id;
 * createAnonymousUser mints a new row with a synthetic email
 * ('vault:<accountId>') + is_anonymous=1 to satisfy the NOT NULL email
 * constraint while signalling this is not a real inbox.
 */
import type { VaultD1 } from '$server/vault/identity';

/** Find a users row by its primary vault account id. Returns null if not found. */
export async function findUserByVaultAccount(
	db: VaultD1,
	accountId: string
): Promise<{ id: string; isAdmin: boolean; adminDeviceVersion: number } | null> {
	const row = await db
		.prepare('SELECT id, is_admin, admin_device_version FROM users WHERE vault_account_id = ? LIMIT 1')
		.bind(accountId)
		.first<{ id: string; is_admin: number; admin_device_version: number }>();
	if (!row) return null;
	return { id: row.id, isAdmin: Boolean(row.is_admin), adminDeviceVersion: row.admin_device_version ?? 1 };
}

/** Find a users row by its recovery/backup vault account id. Returns null if not found. */
export async function findUserByRecoveryAccount(
	db: VaultD1,
	accountId: string
): Promise<{ id: string; isAdmin: boolean; adminDeviceVersion: number } | null> {
	const row = await db
		.prepare('SELECT id, is_admin, admin_device_version FROM users WHERE recovery_account_id = ? LIMIT 1')
		.bind(accountId)
		.first<{ id: string; is_admin: number; admin_device_version: number }>();
	if (!row) return null;
	return { id: row.id, isAdmin: Boolean(row.is_admin), adminDeviceVersion: row.admin_device_version ?? 1 };
}

/**
 * Create a new anonymous user bound to a vault account id.
 *
 * Synthetic-email convention: email = 'vault:' + accountId (unique, never a
 * real inbox). is_anonymous=1 flags the row; vault_account_id carries the
 * identity. is_admin, verified_maker, admin_device_version all default via
 * the schema (0/0/1) — we pass them explicitly so D1 never rejects a NOT NULL
 * constraint regardless of migration order.
 *
 * id is generated via crypto.randomUUID(), matching the pattern used by
 * findOrCreateUserByGitHub and findOrCreateUserByEmail in users.ts.
 *
 * Callers MUST have confirmed findUserByVaultAccount returned null first.
 */
export async function createAnonymousUser(
	db: VaultD1,
	accountId: string
): Promise<{ id: string }> {
	const id = crypto.randomUUID();
	const email = 'vault:' + accountId;
	await db
		.prepare(
			`INSERT INTO users
        (id, email, vault_account_id, is_anonymous, is_admin, verified_maker, admin_device_version, created_at, updated_at)
       VALUES (?, ?, ?, 1, 0, 0, 1, datetime('now'), datetime('now'))`
		)
		.bind(id, email, accountId)
		.run();
	return { id };
}
