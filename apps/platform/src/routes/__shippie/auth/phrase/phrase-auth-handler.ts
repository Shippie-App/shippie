/**
 * Testable core of POST /__shippie/auth/phrase.
 *
 * Flow:
 *   1. Validate fields.
 *   2. Rate-limit on IP.
 *   3. Consume the nonce from KV (single-use; bound to accountId).
 *   4. verifySignature(signingPubkey, `shippie-vault-auth:v1:<nonce>`, sig).
 *   5. registerIdentity (idempotent) — uses `registerSig` (register self-sig).
 *   6. Resolve user: findUserByVaultAccount (primary) → findUserByRecoveryAccount
 *      (recovery/backup) → createAnonymousUser (new-anon).
 *   7. Mint Lucia session → return cookie + { ok, userId, isAnonymous }.
 *   8. If factor is 'recovery' AND user is_admin: ALSO mint shippie_device_verified cookie.
 */
import type { VaultEnv } from '$server/vault/route-helpers';
import { accountIdFor, verifySignature } from '$server/vault/crypto';
import { registerIdentity } from '$server/vault/identity';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';
import { findUserByVaultAccount, findUserByRecoveryAccount, createAnonymousUser } from '$server/auth/phrase-auth';
import { signDeviceMarker, deviceCookieName, DEVICE_TTL_SECONDS } from '$server/admin/device-marker';

export interface PhraseAuthBody {
	signingPubkey: string;
	encryptionPubkey: string;
	nonce: string;
	sig: string;
	registerSig: string;
}

export interface PhraseAuthResult {
	status: number;
	body: object;
	sessionCookie?: {
		name: string;
		value: string;
		attributes: {
			path: string;
			httpOnly: boolean;
			sameSite: string;
			secure: boolean;
			domain?: string;
		};
	};
	deviceCookie?: {
		name: string;
		value: string;
		attributes: {
			path: string;
			httpOnly: boolean;
			sameSite: string;
			secure: boolean;
			maxAge: number;
			domain?: string;
		};
	};
}

// Minimal Lucia surface this handler needs (avoids importing the full Lucia type in tests).
// The `attributes` type uses an intersection so that the real Lucia CookieAttributes
// (which lacks an index signature) satisfies this interface at the call site in +server.ts.
export interface PhraseAuthLucia {
	createSession(userId: string, attrs: Record<string, unknown>): Promise<{ id: string }>;
	createSessionCookie(sessionId: string): {
		name: string;
		value: string;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		attributes: Record<string, any>;
	};
}

export interface PhraseAuthParams {
	env: VaultEnv;
	lucia: PhraseAuthLucia;
	body: PhraseAuthBody;
	/** Whether the request was made over HTTPS (controls cookie name prefix + secure flag). */
	secure?: boolean;
}

export async function handlePhraseAuth({
	env,
	lucia,
	body,
	secure = false
}: PhraseAuthParams): Promise<PhraseAuthResult> {
	const { signingPubkey, encryptionPubkey, nonce, sig, registerSig } = body;

	if (!signingPubkey || !encryptionPubkey || !nonce || !sig || !registerSig) {
		return {
			status: 400,
			body: {
				error: 'bad-request',
				message:
					'signingPubkey, encryptionPubkey, nonce, sig, and registerSig are all required'
			}
		};
	}

	const key = await rateKey('phrase-auth', env.ip, env.authSecret);
	if (!(await checkVaultRateLimit(env.kv, key, 60, 60))) {
		return { status: 429, body: { error: 'rate-limited' } };
	}

	// Derive accountId from the submitted pubkey (server-side, trusted).
	const accountId = await accountIdFor(signingPubkey);

	// Single-use nonce — must have been issued for this exact accountId.
	// Consume first (single-use regardless of downstream outcome).
	const storedAccountId = await env.kv.get(`vault:nonce:${nonce}`);
	await env.kv.delete(`vault:nonce:${nonce}`);
	if (!storedAccountId || storedAccountId !== accountId) {
		return { status: 401, body: { error: 'bad-nonce' } };
	}

	// Verify the auth signature over the nonce challenge BEFORE writing anything.
	const message = `shippie-vault-auth:v1:${nonce}`;
	if (!(await verifySignature(signingPubkey, message, sig))) {
		return { status: 401, body: { error: 'bad-signature' } };
	}

	// Idempotent register — stores the pubkeys so future vault bearer auth also works.
	// Called AFTER nonce+sig verify so we don't write vault_identities for bad callers.
	const regResult = await registerIdentity(env.db, {
		signingPubkey,
		encryptionPubkey,
		sig: registerSig
	});
	if ('error' in regResult) {
		return {
			status: 400,
			body: { error: regResult.error, message: 'register self-signature invalid' }
		};
	}

	// Resolve user by factor:
	//   1. primary  — vault_account_id match
	//   2. recovery — recovery_account_id match (backup/break-glass phrase)
	//   3. new-anon — no match → create anonymous user
	type Factor = 'primary' | 'recovery' | 'new-anon';
	let userId: string;
	let isAnonymous: boolean;
	let factor: Factor;
	let resolvedUser: { id: string; isAdmin: boolean; adminDeviceVersion: number } | null = null;

	const primaryMatch = await findUserByVaultAccount(env.db, accountId);
	if (primaryMatch) {
		userId = primaryMatch.id;
		isAnonymous = false;
		factor = 'primary';
		resolvedUser = primaryMatch;
	} else {
		const recoveryMatch = await findUserByRecoveryAccount(env.db, accountId);
		if (recoveryMatch) {
			userId = recoveryMatch.id;
			isAnonymous = false;
			factor = 'recovery';
			resolvedUser = recoveryMatch;
		} else {
			const created = await createAnonymousUser(env.db, accountId);
			userId = created.id;
			isAnonymous = true;
			factor = 'new-anon';
		}
	}

	// Mint a Lucia session (same attributes as email login — phrase login is first-class).
	const session = await lucia.createSession(userId, {});
	const cookie = lucia.createSessionCookie(session.id);

	const result: PhraseAuthResult = {
		status: 200,
		body: { ok: true, userId, isAnonymous, deviceVerified: false },
		sessionCookie: {
			name: cookie.name,
			value: cookie.value,
			attributes: {
				path: (cookie.attributes.path as string) ?? '/',
				httpOnly: Boolean(cookie.attributes.httpOnly),
				sameSite: (cookie.attributes.sameSite as string) ?? 'lax',
				secure: Boolean(cookie.attributes.secure),
				domain: cookie.attributes.domain as string | undefined
			}
		}
	};

	// Backup-phrase break-glass: if the recovery phrase matched AND the user is an
	// admin, ALSO mint the shippie_device_verified cookie so the admin regains access.
	// Primary phrase and new-anon NEVER set the device cookie here.
	if (factor === 'recovery' && resolvedUser?.isAdmin && env.authSecret) {
		const version = resolvedUser.adminDeviceVersion;
		const deviceToken = await signDeviceMarker(userId, version, env.authSecret);
		const cookieName = deviceCookieName(secure);
		result.deviceCookie = {
			name: cookieName,
			value: deviceToken,
			attributes: {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				secure,
				maxAge: DEVICE_TTL_SECONDS,
				...(secure ? { domain: '.shippie.app' } : {})
			}
		};
		(result.body as Record<string, unknown>).deviceVerified = true;
	}

	return result;
}
