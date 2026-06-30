import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { handlePhraseChallenge } from './phrase-challenge';

/** POST /__shippie/auth/phrase/challenge — body: { signingPubkey } → { nonce } */
export const POST: RequestHandler = async (event) => {
	const env = vaultEnv(event);
	if (!env) return json({ error: 'unavailable' }, { status: 503 });
	const body = (await event.request.json()) as { signingPubkey?: string };
	return handlePhraseChallenge({ env, signingPubkey: body.signingPubkey ?? '' });
};
