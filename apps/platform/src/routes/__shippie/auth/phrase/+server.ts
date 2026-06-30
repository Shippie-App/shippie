import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { vaultEnv } from '$server/vault/route-helpers';
import { handlePhraseAuth } from './phrase-auth-handler';

export const POST: RequestHandler = async (event) => {
	const env = vaultEnv(event);
	if (!env) return json({ error: 'unavailable' }, { status: 503 });

	const lucia = event.locals.lucia;
	if (!lucia) return json({ error: 'unavailable' }, { status: 503 });

	const body = (await event.request.json()) as {
		signingPubkey?: string;
		encryptionPubkey?: string;
		nonce?: string;
		sig?: string;
		registerSig?: string;
	};

	const secure = event.url.protocol === 'https:';
	const result = await handlePhraseAuth({
		env,
		lucia,
		body: {
			signingPubkey: body.signingPubkey ?? '',
			encryptionPubkey: body.encryptionPubkey ?? '',
			nonce: body.nonce ?? '',
			sig: body.sig ?? '',
			registerSig: body.registerSig ?? ''
		},
		secure
	});

	if (result.sessionCookie) {
		const { name, value, attributes } = result.sessionCookie;
		event.cookies.set(name, value, {
			path: attributes.path,
			httpOnly: attributes.httpOnly,
			sameSite: attributes.sameSite as 'lax' | 'strict' | 'none',
			secure: attributes.secure,
			...(attributes.domain ? { domain: attributes.domain } : {})
		});
	}

	if (result.deviceCookie) {
		const { name, value, attributes } = result.deviceCookie;
		event.cookies.set(name, value, {
			path: attributes.path,
			httpOnly: attributes.httpOnly,
			sameSite: attributes.sameSite as 'lax' | 'strict' | 'none',
			secure: attributes.secure,
			maxAge: attributes.maxAge,
			...(attributes.domain ? { domain: attributes.domain } : {})
		});
	}

	return json(result.body, { status: result.status });
};
