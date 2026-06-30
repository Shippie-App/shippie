import { describe, it, expect } from 'vitest';
import { normaliseMnemonic, wordCount, initialPhraseState } from './phrase-login';

describe('normaliseMnemonic', () => {
  it('lowercases input', () => {
    expect(normaliseMnemonic('WORD One TWO')).toBe('word one two');
  });

  it('collapses multiple spaces and trims', () => {
    expect(normaliseMnemonic('  hello   world  ')).toBe('hello world');
  });

  it('collapses newlines and tabs', () => {
    expect(normaliseMnemonic('alpha\nbeta\tgamma')).toBe('alpha beta gamma');
  });

  it('returns empty string for blank input', () => {
    expect(normaliseMnemonic('   ')).toBe('');
  });
});

describe('wordCount', () => {
  it('returns 0 for empty string', () => {
    expect(wordCount('')).toBe(0);
  });

  it('counts a 12-word phrase correctly', () => {
    const phrase = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    expect(wordCount(phrase)).toBe(12);
  });

  it('counts partial phrase', () => {
    expect(wordCount('alpha beta gamma')).toBe(3);
  });
});

describe('initialPhraseState', () => {
  it('returns idle step with empty fields', () => {
    const s = initialPhraseState();
    expect(s.step).toBe('idle');
    expect(s.phraseInput).toBe('');
    expect(s.newPhrase).toBe('');
    expect(s.savedConfirmed).toBe(false);
    expect(s.phraseError).toBe('');
  });
});
