/**
 * Testable core of POST /__shippie/auth/phrase/challenge.
 *
 * Accepts a P-256 signing public key (b64url raw bytes), derives
 *   accountId = b64url(sha256(signingPubkey bytes))
 * via the canonical server-side `accountIdFor`, issues a single-use 120s
 * nonce keyed to that accountId via `issueChallenge`, and returns { nonce }.
 *
 * Rate-limited to 60 challenge requests per IP per 60-second window,
 * using the same `rateKey` / `checkVaultRateLimit` helpers the existing
 * vault challenge route uses (purpose label "phrase-challenge").
 *
 * Kept in a non-route module so it can be imported by tests — route files
 * may only export HTTP verbs (SvelteKit invariant; see CLAUDE.md).
 */
import { json } from '@sveltejs/kit';
import type { VaultEnv } from '$server/vault/route-helpers';
import { accountIdFor } from '$server/vault/crypto';
import { issueChallenge } from '$server/vault/auth';
import { rateKey, checkVaultRateLimit } from '$server/vault/abuse';

export interface PhraseChallengeParams {
	env: VaultEnv;
	signingPubkey: string;
}

export async function handlePhraseChallenge({
	env,
	signingPubkey
}: PhraseChallengeParams): Promise<Response> {
	// Validate: signingPubkey must be a non-empty string.
	if (!signingPubkey) {
		return json({ error: 'bad-request', message: 'signingPubkey is required' }, { status: 400 });
	}

	// Rate-limit per IP (degrades open when AUTH_SECRET is absent).
	const key = await rateKey('phrase-challenge', env.ip, env.authSecret);
	if (!(await checkVaultRateLimit(env.kv, key, 60, 60))) {
		return json({ error: 'rate-limited' }, { status: 429 });
	}

	// Derive the accountId from the submitted pubkey — server-side, trusted.
	// accountIdFor reuses the same sha256 → b64url path the client uses so the
	// nonce is bound to the correct identity.
	const accountId = await accountIdFor(signingPubkey);

	// Issue a single-use nonce stored in KV as vault:nonce:<nonce> → accountId
	// with a 120s TTL (reuses the existing vault issueChallenge).
	const { nonce } = await issueChallenge(env.kv, accountId);

	return json({ nonce });
}
