import { describe, expect, it } from 'bun:test';
import { generateMnemonic, validateMnemonic, mnemonicToSeed } from './mnemonic';
import { b64url } from './crypto-utils';

const ALL_ZERO = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('mnemonic', () => {
  it('generates 12 valid words', () => {
    const m = generateMnemonic();
    expect(m.split(' ')).toHaveLength(12);
    expect(validateMnemonic(m)).toBe(true);
  });
  it('rejects a bad checksum', () => {
    expect(validateMnemonic('abandon '.repeat(12).trim())).toBe(false);
  });
  it('rejects unknown words', () => {
    expect(validateMnemonic('zzz '.repeat(12).trim())).toBe(false);
  });
  it('rejects wrong word count', () => {
    expect(validateMnemonic('abandon about')).toBe(false);
  });
  it('matches the official BIP39 vector (all-zero entropy + TREZOR passphrase)', () => {
    expect(validateMnemonic(ALL_ZERO)).toBe(true);
    const seed = mnemonicToSeed(ALL_ZERO, 'TREZOR');
    // Official seed begins c55257c360c07c72...
    expect(b64url(seed.slice(0, 8))).toBe(b64url(new Uint8Array([0xc5, 0x52, 0x57, 0xc3, 0x60, 0xc0, 0x7c, 0x72])));
  });
});
