/**
 * Tests for handlePhraseAuth — the testable core of
 * POST /__shippie/auth/phrase.
 *
 * Uses vitest (apps/platform invariant: never bun:test here).
 */
import { describe, expect, it, vi } from 'vitest';
import { handlePhraseAuth } from './phrase-auth-handler';
import { FakeVaultDb, FakeKv, testIdentity } from '$server/vault/test-helpers';
import { FakePhraseDb } from '$server/auth/phrase-auth.test';
import { accountIdFor, b64url } from '$server/vault/crypto';
import { issueChallenge } from '$server/vault/auth';
import { importEcdsaPrivate } from '@shippie/vault';
import type { VaultEnv } from '$server/vault/route-helpers';

// ---------------------------------------------------------------------------
// CompositeDb — satisfies VaultD1 for both vault ops and users table ops.
// ---------------------------------------------------------------------------

class CompositeDb {
	vaultDb = new FakeVaultDb();
	phraseDb = new FakePhraseDb();

	prepare(sql: string) {
		const s = sql.replace(/\s+/g, ' ').trim();
		if (
			s.includes('vault_identities') ||
			s.includes('vault_sessions') ||
			s.includes('vault_objects') ||
			s.includes('vault_transfers')
		) {
			return this.vaultDb.prepare(sql);
		}
		return this.phraseDb.prepare(sql);
	}
}

// ---------------------------------------------------------------------------
// Helper: seed a user row into the CompositeDb's phraseDb
// ---------------------------------------------------------------------------

function seedUser(
	db: CompositeDb,
	opts: {
		id: string;
		vaultAccountId?: string;
		recoveryAccountId?: string;
		isAdmin?: boolean;
		adminDeviceVersion?: number;
	}
) {
	db.phraseDb.rows.push({
		id: opts.id,
		email: opts.vaultAccountId ? `vault:${opts.vaultAccountId}` : `vault:${opts.recoveryAccountId}`,
		vault_account_id: opts.vaultAccountId ?? null,
		recovery_account_id: opts.recoveryAccountId ?? null,
		is_anonymous: 0,
		is_admin: opts.isAdmin ? 1 : 0,
		admin_device_version: opts.adminDeviceVersion ?? 1
	});
}

// ---------------------------------------------------------------------------
// Lucia stub
// ---------------------------------------------------------------------------

function makeLucia() {
	let sessionCounter = 0;
	return {
		createSession: vi.fn(async (userId: string) => {
			const id = `sess-${++sessionCounter}`;
			return { id, userId, fresh: false, expiresAt: new Date(Date.now() + 86400000) };
		}),
		createSessionCookie: vi.fn((sessionId: string) => ({
			name: 'shippie_session',
			value: sessionId,
			attributes: { path: '/', httpOnly: true, sameSite: 'lax', secure: false }
		})),
		sessionCookieName: 'shippie_session'
	};
}

// ---------------------------------------------------------------------------
// Sign a message with the test identity's signing key
// ---------------------------------------------------------------------------

async function signMsg(
	identity: Awaited<ReturnType<typeof testIdentity>>,
	message: string
): Promise<string> {
	const priv = await importEcdsaPrivate(identity.signing.jwk);
	const sig = new Uint8Array(
		await crypto.subtle.sign(
			{ name: 'ECDSA', hash: 'SHA-256' },
			priv,
			new TextEncoder().encode(message)
		)
	);
	return b64url(sig);
}

// ---------------------------------------------------------------------------
// Setup helper
// ---------------------------------------------------------------------------

async function setup() {
	const db = new CompositeDb();
	const kv = new FakeKv();
	const identity = await testIdentity();
	const env: VaultEnv = {
		db: db as never,
		r2: {} as never,
		kv,
		authSecret: 'test-secret',
		ip: '127.0.0.1'
	};
	const lucia = makeLucia();

	const signingPubkey = b64url(identity.signing.publicRaw);
	const encryptionPubkey = b64url(identity.encryption.publicRaw);

	// db is also returned so tests can seed rows via seedUser(db, ...)
	return { db, kv, identity, env, lucia, signingPubkey, encryptionPubkey };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('handlePhraseAuth', () => {
	it('creates an anonymous user and returns ok + sessionCookie on first phrase login', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv } = await setup();
		const accountId = await accountIdFor(signingPubkey);
		const { nonce } = await issueChallenge(kv, accountId);

		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig }
		});

		expect(result.status).toBe(200);
		expect(result.body).toMatchObject({ ok: true, isAnonymous: true });
		expect(typeof (result.body as { userId: string }).userId).toBe('string');
		expect(result.sessionCookie).toBeDefined();
		expect(result.sessionCookie!.name).toBe('shippie_session');
	});

	it('returns the existing userId on second login with same phrase', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv } = await setup();
		const accountId = await accountIdFor(signingPubkey);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);

		// First login
		const { nonce: n1 } = await issueChallenge(kv, accountId);
		const r1 = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: {
				signingPubkey,
				encryptionPubkey,
				nonce: n1,
				sig: await signMsg(identity, `shippie-vault-auth:v1:${n1}`),
				registerSig
			}
		});
		expect(r1.status).toBe(200);
		const userId1 = (r1.body as { userId: string }).userId;

		// Second login
		const { nonce: n2 } = await issueChallenge(kv, accountId);
		const r2 = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: {
				signingPubkey,
				encryptionPubkey,
				nonce: n2,
				sig: await signMsg(identity, `shippie-vault-auth:v1:${n2}`),
				registerSig
			}
		});
		expect(r2.status).toBe(200);
		const userId2 = (r2.body as { userId: string }).userId;

		expect(userId2).toBe(userId1);
	});

	it('rejects a bad nonce with 401 bad-nonce', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey } = await setup();
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const badNonce = 'ghost-nonce';
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${badNonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce: badNonce, sig: authSig, registerSig }
		});

		expect(result.status).toBe(401);
		expect((result.body as { error: string }).error).toBe('bad-nonce');
	});

	it('rejects a bad auth signature with 401 bad-signature', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv } = await setup();
		const accountId = await accountIdFor(signingPubkey);
		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		// Sign with wrong message — correct nonce but wrong payload
		const wrongSig = await signMsg(identity, 'wrong-message');

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: wrongSig, registerSig }
		});

		expect(result.status).toBe(401);
		expect((result.body as { error: string }).error).toBe('bad-signature');
	});

	it('returns 400 when required fields are missing', async () => {
		const { env, lucia } = await setup();

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey: '', encryptionPubkey: '', nonce: '', sig: '', registerSig: '' }
		});

		expect(result.status).toBe(400);
	});

	it('nonce is single-use — replaying it yields 401 bad-nonce', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv } = await setup();
		const accountId = await accountIdFor(signingPubkey);
		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);
		const body = { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig };

		const r1 = await handlePhraseAuth({ env, lucia: lucia as never, body });
		expect(r1.status).toBe(200);

		// Second use — nonce was deleted from KV
		const r2 = await handlePhraseAuth({ env, lucia: lucia as never, body });
		expect(r2.status).toBe(401);
		expect((r2.body as { error: string }).error).toBe('bad-nonce');
	});

	// -------------------------------------------------------------------------
	// Phase 2: backup-phrase (recovery) extension tests
	// -------------------------------------------------------------------------

	it('backup-phrase for admin: recovery match → session + device cookie set (deviceVerified: true)', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv, db } = await setup();
		const accountId = await accountIdFor(signingPubkey);

		// Seed an admin user whose recovery_account_id matches this phrase's accountId.
		seedUser(db, {
			id: 'admin-user-id',
			recoveryAccountId: accountId,
			isAdmin: true,
			adminDeviceVersion: 1
		});

		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig },
			secure: false
		});

		expect(result.status).toBe(200);
		expect((result.body as Record<string, unknown>).userId).toBe('admin-user-id');
		expect((result.body as Record<string, unknown>).isAnonymous).toBe(false);
		expect((result.body as Record<string, unknown>).deviceVerified).toBe(true);
		// Device cookie must be set with the plain (insecure) cookie name
		expect(result.deviceCookie).toBeDefined();
		expect(result.deviceCookie!.name).toBe('shippie_device_verified');
		expect(result.sessionCookie).toBeDefined();
	});

	it('primary-phrase for admin: primary match → session but NO device cookie', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv, db } = await setup();
		const accountId = await accountIdFor(signingPubkey);

		// Seed an admin user whose vault_account_id (primary) matches.
		seedUser(db, {
			id: 'admin-user-id',
			vaultAccountId: accountId,
			isAdmin: true,
			adminDeviceVersion: 1
		});

		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig },
			secure: false
		});

		expect(result.status).toBe(200);
		expect((result.body as Record<string, unknown>).userId).toBe('admin-user-id');
		// Primary phrase must NOT mint the device cookie
		expect(result.deviceCookie).toBeUndefined();
		expect((result.body as Record<string, unknown>).deviceVerified).toBe(false);
	});

	it('recovery-match for non-admin: session but NO device cookie (only admins elevate)', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv, db } = await setup();
		const accountId = await accountIdFor(signingPubkey);

		// Seed a non-admin user whose recovery_account_id matches.
		seedUser(db, {
			id: 'regular-user-id',
			recoveryAccountId: accountId,
			isAdmin: false,
			adminDeviceVersion: 1
		});

		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig }
		});

		expect(result.status).toBe(200);
		expect((result.body as Record<string, unknown>).userId).toBe('regular-user-id');
		// Non-admin recovery must NOT mint the device cookie
		expect(result.deviceCookie).toBeUndefined();
		expect((result.body as Record<string, unknown>).deviceVerified).toBe(false);
	});

	it('backup-phrase with secure:true uses __Secure- prefixed cookie name', async () => {
		const { env, lucia, identity, signingPubkey, encryptionPubkey, kv, db } = await setup();
		const accountId = await accountIdFor(signingPubkey);

		seedUser(db, {
			id: 'admin-user-id',
			recoveryAccountId: accountId,
			isAdmin: true,
			adminDeviceVersion: 2
		});

		const { nonce } = await issueChallenge(kv, accountId);
		const registerSig = await signMsg(identity, `shippie-vault-register:v1:${signingPubkey}`);
		const authSig = await signMsg(identity, `shippie-vault-auth:v1:${nonce}`);

		const result = await handlePhraseAuth({
			env,
			lucia: lucia as never,
			body: { signingPubkey, encryptionPubkey, nonce, sig: authSig, registerSig },
			secure: true
		});

		expect(result.status).toBe(200);
		expect(result.deviceCookie).toBeDefined();
		expect(result.deviceCookie!.name).toBe('__Secure-shippie_device_verified');
		// Secure cookie must carry the domain attribute
		expect(result.deviceCookie!.attributes.domain).toBe('.shippie.app');
	});
});
