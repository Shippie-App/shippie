import { describe, expect, it } from 'bun:test';
import { deriveHandle } from './handle.ts';

describe('deriveHandle', () => {
  it('is deterministic for an accountId', () => {
    expect(deriveHandle('abc123')).toBe(deriveHandle('abc123'));
  });
  it('produces a two-word "Adjective Animal" name', () => {
    expect(deriveHandle('xyz')).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });
  it('differs across accounts (usually)', () => {
    const names = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(deriveHandle));
    expect(names.size).toBeGreaterThan(1);
  });
});
