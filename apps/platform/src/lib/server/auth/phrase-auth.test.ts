import { describe, expect, it } from 'vitest';
import { findUserByVaultAccount, createAnonymousUser } from './phrase-auth';
import type { VaultD1 } from '$server/vault/identity';

// ---------------------------------------------------------------------------
// Minimal D1 fake — covers only the SQL paths phrase-auth.ts exercises.
// ---------------------------------------------------------------------------

interface FakeUserRow {
	id: string;
	email: string;
	vault_account_id: string | null;
	recovery_account_id: string | null;
	is_anonymous: number;
	is_admin: number;
	admin_device_version: number;
}

export class FakePhraseDb implements VaultD1 {
	rows: FakeUserRow[] = [];

	prepare(sql: string) {
		const db = this;
		let args: unknown[] = [];
		const s = sql.replace(/\s+/g, ' ').trim();

		const stmt = {
			bind(...a: unknown[]) {
				args = a;
				return stmt;
			},
			async first<T = unknown>(): Promise<T | null> {
				if (s.includes('FROM users') && s.includes('vault_account_id') && !s.includes('recovery_account_id')) {
					// SELECT id, is_admin, admin_device_version FROM users WHERE vault_account_id = ?
					const row = db.rows.find((r) => r.vault_account_id === String(args[0]));
					if (!row) return null;
					return { id: row.id, is_admin: row.is_admin, admin_device_version: row.admin_device_version } as T;
				}
				if (s.includes('FROM users') && s.includes('recovery_account_id')) {
					// SELECT id, is_admin, admin_device_version FROM users WHERE recovery_account_id = ?
					const row = db.rows.find((r) => r.recovery_account_id === String(args[0]));
					if (!row) return null;
					return { id: row.id, is_admin: row.is_admin, admin_device_version: row.admin_device_version } as T;
				}
				return null;
			},
			async all<T = unknown>(): Promise<{ results: T[] }> {
				return { results: [] };
			},
			async run(): Promise<unknown> {
				// INSERT INTO users (id, email, vault_account_id, is_anonymous, ...)
				if (s.startsWith('INSERT INTO users')) {
					const [id, email, vault_account_id] = args as string[];
					db.rows.push({
						id: id!,
						email: email!,
						vault_account_id: vault_account_id!,
						recovery_account_id: null,
						is_anonymous: 1,
						is_admin: 0,
						admin_device_version: 1
					});
				}
				return {};
			}
		};
		return stmt;
	}
}

// ---------------------------------------------------------------------------
// Tests: findUserByVaultAccount
// ---------------------------------------------------------------------------

describe('findUserByVaultAccount', () => {
	it('returns null when no user has that vault_account_id', async () => {
		const db = new FakePhraseDb();
		const result = await findUserByVaultAccount(db, 'no-such-id');
		expect(result).toBeNull();
	});

	it('returns { id, isAdmin, adminDeviceVersion } when a matching row exists', async () => {
		const db = new FakePhraseDb();
		db.rows.push({ id: 'u1', email: 'vault:acct-abc', vault_account_id: 'acct-abc', recovery_account_id: null, is_anonymous: 1, is_admin: 0, admin_device_version: 1 });
		const result = await findUserByVaultAccount(db, 'acct-abc');
		expect(result).toEqual({ id: 'u1', isAdmin: false, adminDeviceVersion: 1 });
	});

	it('does not return a row for a different vault_account_id', async () => {
		const db = new FakePhraseDb();
		db.rows.push({ id: 'u1', email: 'vault:acct-abc', vault_account_id: 'acct-abc', recovery_account_id: null, is_anonymous: 1, is_admin: 0, admin_device_version: 1 });
		const result = await findUserByVaultAccount(db, 'acct-xyz');
		expect(result).toBeNull();
	});
});

// ---------------------------------------------------------------------------
// Tests: createAnonymousUser
// ---------------------------------------------------------------------------

describe('createAnonymousUser', () => {
	it('inserts a user row and returns its id', async () => {
		const db = new FakePhraseDb();
		const result = await createAnonymousUser(db, 'acct-xyz');
		expect(typeof result.id).toBe('string');
		expect(result.id.length).toBeGreaterThan(0);
		// Row must be present in the fake
		const found = db.rows.find((r) => r.vault_account_id === 'acct-xyz');
		expect(found).toBeTruthy();
	});

	it("sets email to 'vault:' + accountId", async () => {
		const db = new FakePhraseDb();
		await createAnonymousUser(db, 'acct-xyz');
		const found = db.rows.find((r) => r.vault_account_id === 'acct-xyz');
		expect(found?.email).toBe('vault:acct-xyz');
	});

	it('sets is_anonymous to 1', async () => {
		const db = new FakePhraseDb();
		await createAnonymousUser(db, 'acct-anon');
		const found = db.rows.find((r) => r.vault_account_id === 'acct-anon');
		expect(found?.is_anonymous).toBe(1);
	});

	it('sets vault_account_id on the row', async () => {
		const db = new FakePhraseDb();
		await createAnonymousUser(db, 'acct-vault');
		const found = db.rows.find((r) => r.vault_account_id === 'acct-vault');
		expect(found?.vault_account_id).toBe('acct-vault');
	});

	it('returns the id that was inserted', async () => {
		const db = new FakePhraseDb();
		const result = await createAnonymousUser(db, 'acct-check');
		const found = db.rows.find((r) => r.vault_account_id === 'acct-check');
		expect(found?.id).toBe(result.id);
	});

	it('generates distinct ids for different accountIds (uuid)', async () => {
		const db = new FakePhraseDb();
		const a = await createAnonymousUser(db, 'acct-1');
		const b = await createAnonymousUser(db, 'acct-2');
		expect(a.id).not.toBe(b.id);
	});

	it('generates distinct emails for different accountIds (unique synthetic emails)', async () => {
		const db = new FakePhraseDb();
		await createAnonymousUser(db, 'acct-1');
		await createAnonymousUser(db, 'acct-2');
		const emails = db.rows.map((r) => r.email);
		expect(new Set(emails).size).toBe(emails.length);
	});
});
