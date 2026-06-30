/**
 * Task 5.2 tests — crypto.ts
 * encrypt→decrypt round-trips; wrong passphrase fails to decrypt.
 */
import { describe, it, expect, beforeAll } from 'bun:test';

// Set up crypto in the test environment. Bun's crypto.subtle is available
// globally, but we need to make sure PBKDF2 works without a DOM context.

import { deriveKey, encrypt, decrypt, packFrame, unpackFrame } from './crypto.ts';

describe('crypto: encrypt/decrypt round-trip', () => {
  it('derives a key without throwing', async () => {
    const key = await deriveKey('mango · river · temple · rain · silk · seven');
    expect(key).toBeTruthy();
    expect(key.type).toBe('secret');
  });

  it('encrypt → decrypt round-trips the plaintext', async () => {
    const passphrase = 'mango · river · temple · rain · silk · seven';
    const key = await deriveKey(passphrase);
    const plaintext = new TextEncoder().encode('Hello from wayfarer sync');
    const frame = await encrypt(key, plaintext);
    const decrypted = await decrypt(key, frame);
    expect(decrypted).toEqual(plaintext);
  });

  it('decrypt with wrong passphrase throws', async () => {
    const rightKey = await deriveKey('mango · river · temple · rain · silk · seven');
    const wrongKey = await deriveKey('wrong · code · here · bad · key · fail');
    const plaintext = new TextEncoder().encode('secret data');
    const frame = await encrypt(rightKey, plaintext);
    await expect(decrypt(wrongKey, frame)).rejects.toThrow();
  });

  it('packFrame/unpackFrame round-trips a frame', async () => {
    const key = await deriveKey('test-passphrase');
    const plaintext = new TextEncoder().encode('pack test');
    const frame = await encrypt(key, plaintext);
    const packed = packFrame(frame);
    const unpacked = unpackFrame(packed);
    expect(unpacked.nonce).toEqual(frame.nonce);
    expect(unpacked.ciphertext).toEqual(frame.ciphertext);
  });

  it('unpackFrame throws on frame too short', () => {
    const shortBytes = new Uint8Array(10); // < 12 + 16
    expect(() => unpackFrame(shortBytes)).toThrow('frame too short');
  });

  it('two encryptions of same plaintext produce different nonces', async () => {
    const key = await deriveKey('abc');
    const pt = new TextEncoder().encode('test');
    const f1 = await encrypt(key, pt);
    const f2 = await encrypt(key, pt);
    // Nonces should be random / different
    const equal = f1.nonce.every((b, i) => b === f2.nonce[i]);
    expect(equal).toBe(false);
  });
});
