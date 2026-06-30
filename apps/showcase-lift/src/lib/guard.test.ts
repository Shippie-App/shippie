import { describe, expect, it } from 'bun:test';
import { shouldConfirmDiscard } from './guard.ts';

describe('shouldConfirmDiscard', () => {
  it('returns false when not dirty', () => {
    expect(shouldConfirmDiscard(false)).toBe(false);
  });

  it('returns true when dirty', () => {
    expect(shouldConfirmDiscard(true)).toBe(true);
  });
});
