/**
 * phrase-login.ts — pure helpers for the "Continue with phrase" UI.
 *
 * Kept in a tiny colocated module so the Svelte component stays readable and
 * the logic is unit-testable without a DOM harness.
 */

/** Normalise a pasted/typed mnemonic: trim, collapse whitespace, lowercase. */
export function normaliseMnemonic(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Count words in a (possibly partial) normalised phrase. */
export function wordCount(normalised: string): number {
  if (!normalised) return 0;
  return normalised.split(' ').filter(Boolean).length;
}

export type PhraseStep =
  | 'idle'
  | 'enter-phrase'
  | 'show-new-phrase'
  | 'working'
  | 'done'
  | 'error';

export interface PhraseState {
  step: PhraseStep;
  /** Raw textarea value (restore mode). */
  phraseInput: string;
  /** Generated phrase (new-phrase mode). */
  newPhrase: string;
  /** User has clicked "I saved it". */
  savedConfirmed: boolean;
  /** Latest error message, if any. */
  phraseError: string;
}

export function initialPhraseState(): PhraseState {
  return {
    step: 'idle',
    phraseInput: '',
    newPhrase: '',
    savedConfirmed: false,
    phraseError: '',
  };
}
