/**
 * BIP39 recovery phrases, via the audited `@scure/bip39` (zero-dep, Workers- and
 * browser-safe, test-vector validated). We deliberately do not hand-roll the
 * wordlist/checksum/seed math — this is the user's only secret.
 */
import {
  generateMnemonic as scureGenerate,
  validateMnemonic as scureValidate,
  mnemonicToSeedSync,
} from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

/** A fresh 12-word recovery phrase (128-bit entropy). */
export function generateMnemonic(): string {
  return scureGenerate(wordlist, 128);
}

/** Normalise then validate a phrase against the BIP39 wordlist + checksum. */
export function validateMnemonic(phrase: string): boolean {
  const normalised = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  return scureValidate(normalised, wordlist);
}

/** Derive the 64-byte BIP39 seed (PBKDF2-SHA512, 2048 rounds). Optional passphrase. */
export function mnemonicToSeed(phrase: string, passphrase = ''): Uint8Array {
  return mnemonicToSeedSync(phrase.normalize('NFKD'), passphrase);
}
