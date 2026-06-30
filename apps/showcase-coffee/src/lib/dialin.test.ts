import { describe, expect, test } from 'bun:test';
import type { CupAxis } from '../types.ts';
import { dialInAdvice } from './dialin.ts';

const base: Record<CupAxis, number> = { brightness: 6, body: 6, sweetness: 6, complexity: 6, clean: 7 };

describe('dialInAdvice', () => {
  test('prioritises clean cups when clean score is low', () => {
    expect(dialInAdvice({ ...base, clean: 3 }).title).toBe('clean it up');
  });

  test('rounds acidity when brightness is high and sweetness is low', () => {
    expect(dialInAdvice({ ...base, brightness: 9, sweetness: 4 }).title).toBe('round the acidity');
  });

  test('holds a balanced recipe', () => {
    expect(dialInAdvice(base).title).toBe('hold this recipe');
  });
});
