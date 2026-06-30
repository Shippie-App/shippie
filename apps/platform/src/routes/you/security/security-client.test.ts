import { describe, expect, it } from 'vitest';
import { accountIdFor, verifySignature } from '$lib/server/vault/crypto';
import {
  buildSecuritySetupPayload,
  createSecurityPhrase,
  normaliseSecurityPhrase,
  validSecurityPhrase,
} from './security-client';

describe('security setup client payload', () => {
  it('builds verifiable primary and backup challenge signatures', async () => {
    let counter = 0;
    const requestChallenge = async (signingPubkey: string) => {
      counter += 1;
      return `nonce-${counter}-${signingPubkey.slice(0, 24)}`;
    };

    const payload = await buildSecuritySetupPayload({
      primaryPhrase: createSecurityPhrase(),
      backupPhrase: createSecurityPhrase(),
      requestChallenge,
    });

    expect(payload.primary.accountId).not.toBe(payload.backup.accountId);
    expect(await accountIdFor(payload.primary.signingPubkey)).toBe(payload.primary.accountId);
    expect(await accountIdFor(payload.backup.signingPubkey)).toBe(payload.backup.accountId);

    await expect(
      verifySignature(
        payload.primary.signingPubkey,
        `shippie-vault-auth:v1:${payload.primary.nonce}`,
        payload.primary.sig,
      ),
    ).resolves.toBe(true);
    await expect(
      verifySignature(payload.backup.signingPubkey, `shippie-vault-auth:v1:${payload.backup.nonce}`, payload.backup.sig),
    ).resolves.toBe(true);
  });

  it('normalises phrases before validation and derivation', async () => {
    const phrase = createSecurityPhrase();
    const noisy = `  ${phrase.toUpperCase().replace(/\s+/g, '   ')}  `;

    expect(normaliseSecurityPhrase(noisy)).toBe(phrase);
    expect(validSecurityPhrase(noisy)).toBe(true);
  });

  it('rejects identical primary and backup phrases', async () => {
    const phrase = createSecurityPhrase();

    await expect(
      buildSecuritySetupPayload({
        primaryPhrase: phrase,
        backupPhrase: phrase,
        requestChallenge: async () => 'nonce-identical-phrase-check',
      }),
    ).rejects.toThrow('phrases_must_differ');
  });

  it('rejects invalid phrases before requesting a challenge', async () => {
    let challengeCalls = 0;

    await expect(
      buildSecuritySetupPayload({
        primaryPhrase: 'not a valid phrase',
        backupPhrase: createSecurityPhrase(),
        requestChallenge: async () => {
          challengeCalls += 1;
          return 'nonce-should-not-be-used';
        },
      }),
    ).rejects.toThrow('invalid_phrase');
    expect(challengeCalls).toBe(0);
  });
});
