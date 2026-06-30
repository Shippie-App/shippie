/**
 * Tests for handlePhraseChallenge — the testable core of
 * POST /__shippie/auth/phrase/challenge.
 *
 * Uses vitest (apps/platform invariant: never bun:test here).
 * FakeKv is imported from the vault test-helpers; FakePhraseDb is
 * re-exported from phrase-auth.test.ts (vitest allows test files to export).
 */
import { describe, expect, it } from 'vitest';
import { handlePhraseChallenge } from './phrase-challenge';
import { FakeKv } from '$server/vault/test-helpers';
import { FakePhraseDb } from '$server/auth/phrase-auth.test';
import type { VaultEnv } from '$server/vault/route-helpers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEnv(overrides?: Partial<VaultEnv>): VaultEnv {
	return {
		db: new FakePhraseDb() as unknown as import('$server/vault/identity').VaultD1,
		r2: {} as never,
		kv: new FakeKv(),
		authSecret: 'test-secret',
		ip: '127.0.0.1',
		...overrides
	};
}

// A realistic non-empty b64url string (doesn't need to be a valid P-256 point
// for the challenge route — accountIdFor just sha256-hashes the decoded bytes).
const VALID_PUBKEY =
	'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('handlePhraseChallenge', () => {
	it('returns 200 with a nonce for a valid signingPubkey', async () => {
		const env = makeEnv();
		const res = await handlePhraseChallenge({ env, signingPubkey: VALID_PUBKEY });
		expect(res.status).toBe(200);
		const body = (await res.json()) as { nonce: string };
		expect(typeof body.nonce).toBe('string');
		expect(body.nonce.length).toBeGreaterThan(0);
	});

	it('stores the nonce in KV keyed to the derived accountId', async () => {
		const kv = new FakeKv();
		const env = makeEnv({ kv });
		const res = await handlePhraseChallenge({ env, signingPubkey: VALID_PUBKEY });
		const { nonce } = (await res.json()) as { nonce: string };

		// The nonce must be stored as vault:nonce:<nonce> → accountId
		const storedAccountId = await kv.get(`vault:nonce:${nonce}`);
		expect(typeof storedAccountId).toBe('string');
		expect(storedAccountId!.length).toBeGreaterThan(0);
	});

	it('returns 400 when signingPubkey is an empty string', async () => {
		const env = makeEnv();
		const res = await handlePhraseChallenge({ env, signingPubkey: '' });
		expect(res.status).toBe(400);
	});

	it('returns 429 when the per-IP rate limit is exceeded', async () => {
		const kv = new FakeKv();
		const env = makeEnv({ kv });

		// Exhaust the 60-request window
		for (let i = 0; i < 60; i++) {
			await handlePhraseChallenge({ env, signingPubkey: VALID_PUBKEY });
		}

		// The 61st request must be rate-limited
		const res = await handlePhraseChallenge({ env, signingPubkey: VALID_PUBKEY });
		expect(res.status).toBe(429);
	});
});
