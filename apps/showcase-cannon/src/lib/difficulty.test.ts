import { describe, it, expect } from 'vitest';
import { difficultyFromH2H } from './matchday';
import type { H2HRecord } from './types';

const rec = (w: number, d: number, l: number): H2HRecord => ({ record: { w, d, l }, recent: [], insight: '' });

describe('difficultyFromH2H', () => {
  it('strong record → winnable', () => { expect(difficultyFromH2H(rec(7, 2, 1))).toBe('winnable'); });
  it('poor record → hard', () => { expect(difficultyFromH2H(rec(1, 2, 7))).toBe('hard'); });
  it('balanced record → mid', () => { expect(difficultyFromH2H(rec(4, 2, 4))).toBe('mid'); });
  it('no data → null (caller falls back)', () => {
    expect(difficultyFromH2H(undefined)).toBeNull();
    expect(difficultyFromH2H(rec(0, 0, 0))).toBeNull();
  });
});
