import {
  b64url,
  deriveIdentity,
  generateMnemonic,
  importEcdsaPrivate,
  mnemonicToSeed,
  validateMnemonic,
  type VaultIdentity,
} from '@shippie/vault';

const AUTH_MESSAGE_PREFIX = 'shippie-vault-auth:v1:';

export interface SecuritySetupFactor {
  accountId: string;
  signingPubkey: string;
  encryptionPubkey: string;
  nonce: string;
  sig: string;
}

export interface SecuritySetupPayload {
  primary: SecuritySetupFactor;
  backup: SecuritySetupFactor;
}

export type PhraseChallengeRequester = (signingPubkey: string) => Promise<string>;

export function createSecurityPhrase(): string {
  return generateMnemonic();
}

export function normaliseSecurityPhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validSecurityPhrase(phrase: string): boolean {
  return validateMnemonic(normaliseSecurityPhrase(phrase));
}

export async function requestPhraseChallenge(signingPubkey: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl('/__shippie/auth/phrase/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ signingPubkey }),
  });
  if (!res.ok) throw new Error(`challenge_failed:${res.status}`);

  const body = (await res.json()) as { nonce?: unknown };
  if (typeof body.nonce !== 'string' || body.nonce.length < 16) throw new Error('challenge_missing_nonce');
  return body.nonce;
}

async function derivePhraseIdentity(phrase: string): Promise<VaultIdentity> {
  const normalised = normaliseSecurityPhrase(phrase);
  if (!validateMnemonic(normalised)) throw new Error('invalid_phrase');
  return deriveIdentity(mnemonicToSeed(normalised));
}

async function signAuthNonce(identity: VaultIdentity, nonce: string): Promise<string> {
  const priv = await importEcdsaPrivate(identity.signing.jwk);
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      priv,
      new TextEncoder().encode(`${AUTH_MESSAGE_PREFIX}${nonce}`),
    ),
  );
  return b64url(sig);
}

async function buildFactor(identity: VaultIdentity, requestChallenge: PhraseChallengeRequester): Promise<SecuritySetupFactor> {
  const signingPubkey = b64url(identity.signing.publicRaw);
  const encryptionPubkey = b64url(identity.encryption.publicRaw);
  const nonce = await requestChallenge(signingPubkey);
  return {
    accountId: identity.accountId,
    signingPubkey,
    encryptionPubkey,
    nonce,
    sig: await signAuthNonce(identity, nonce),
  };
}

export async function buildSecuritySetupPayload(input: {
  primaryPhrase: string;
  backupPhrase: string;
  requestChallenge: PhraseChallengeRequester;
}): Promise<SecuritySetupPayload> {
  const primary = await derivePhraseIdentity(input.primaryPhrase);
  const backup = await derivePhraseIdentity(input.backupPhrase);
  if (primary.accountId === backup.accountId) throw new Error('phrases_must_differ');

  return {
    primary: await buildFactor(primary, input.requestChallenge),
    backup: await buildFactor(backup, input.requestChallenge),
  };
}
