import { describe, expect, it } from 'bun:test';
import { deriveIdentity, appBackupKey } from './keys';
import { mnemonicToSeed } from './mnemonic';
import { b64url } from './crypto-utils';

const M = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const M2 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

describe('keys', () => {
  it('derivation is deterministic for a phrase', async () => {
    const a = await deriveIdentity(mnemonicToSeed(M));
    const b = await deriveIdentity(mnemonicToSeed(M));
    expect(a.accountId).toBe(b.accountId);
    expect(b64url(a.vaultKey)).toBe(b64url(b.vaultKey));
    expect(a.signing.jwk.x).toBe(b.signing.jwk.x);
  });
  it('different phrases → different accountIds', async () => {
    const a = await deriveIdentity(mnemonicToSeed(M));
    const b = await deriveIdentity(mnemonicToSeed(M2));
    expect(a.accountId).not.toBe(b.accountId);
  });
  it('signing and encryption keys are distinct', async () => {
    const id = await deriveIdentity(mnemonicToSeed(M));
    expect(b64url(id.signing.publicRaw)).not.toBe(b64url(id.encryption.publicRaw));
  });
  it('accountId is a 32-byte hash, url-safe', async () => {
    const id = await deriveIdentity(mnemonicToSeed(M));
    expect(id.accountId).not.toMatch(/[+/=]/);
    expect(id.vaultKey.length).toBe(32);
  });
  it('sync room id + secret are deterministic per phrase, distinct from each other', async () => {
    const a = await deriveIdentity(mnemonicToSeed(M));
    const b = await deriveIdentity(mnemonicToSeed(M));
    // Same phrase → same room + secret, so two devices meet and can decrypt.
    expect(a.syncRoomId).toBe(b.syncRoomId);
    expect(a.syncSecret).toBe(b.syncSecret);
    // The room id (which the relay learns) must not equal the secret that
    // decrypts the traffic.
    expect(a.syncRoomId).not.toBe(a.syncSecret);
    expect(a.syncRoomId.startsWith('vault-')).toBe(true);
  });
  it('different phrases → different sync rooms', async () => {
    const a = await deriveIdentity(mnemonicToSeed(M));
    const b = await deriveIdentity(mnemonicToSeed(M2));
    expect(a.syncRoomId).not.toBe(b.syncRoomId);
    expect(a.syncSecret).not.toBe(b.syncSecret);
  });
  it('appBackupKey differs per app, stable per app', async () => {
    const id = await deriveIdentity(mnemonicToSeed(M));
    const w1 = await appBackupKey(id.vaultKey, 'wayfarer');
    const w2 = await appBackupKey(id.vaultKey, 'wayfarer');
    const c = await appBackupKey(id.vaultKey, 'cannon');
    expect(b64url(w1)).toBe(b64url(w2));
    expect(b64url(w1)).not.toBe(b64url(c));
    expect(w1.length).toBe(32);
  });
});
