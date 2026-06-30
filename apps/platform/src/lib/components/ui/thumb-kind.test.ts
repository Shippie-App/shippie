import { describe, it, expect } from 'vitest';
import { thumbKindFor, THUMB_KINDS } from './thumb-kind.js';

describe('thumbKindFor', () => {
  it('is deterministic — same slug always returns same kind', () => {
    const slug = 'my-cool-app';
    const first = thumbKindFor({ slug });
    const second = thumbKindFor({ slug });
    const third = thumbKindFor({ slug });
    expect(first).toBe(second);
    expect(second).toBe(third);
  });

  it('maps known category "games" → "sunset"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'games' })).toBe('sunset');
  });

  it('maps known category "food-drink" → "dune"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'food-drink' })).toBe('dune');
  });

  it('maps known category "social" → "plum"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'social' })).toBe('plum');
  });

  it('maps known category "health-fitness" → "botanic"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'health-fitness' })).toBe('botanic');
  });

  it('maps known category "tools" → "silentlake"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'tools' })).toBe('silentlake');
  });

  it('maps known category "news" → "mono"', () => {
    expect(thumbKindFor({ slug: 'x', category: 'news' })).toBe('mono');
  });

  it('output is always a member of THUMB_KINDS', () => {
    const slugs = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];
    for (const slug of slugs) {
      expect(THUMB_KINDS).toContain(thumbKindFor({ slug }));
    }
  });

  it('output is always a member of THUMB_KINDS for category-resolved inputs', () => {
    expect(THUMB_KINDS).toContain(thumbKindFor({ slug: 'x', category: 'games' }));
    expect(THUMB_KINDS).toContain(thumbKindFor({ slug: 'x', category: null }));
    expect(THUMB_KINDS).toContain(thumbKindFor({ slug: 'x', category: undefined }));
  });

  it('falls back to slug hash for unknown category', () => {
    const result = thumbKindFor({ slug: 'my-app', category: 'unknown-category' });
    expect(THUMB_KINDS).toContain(result);
    // Same result when called again
    expect(thumbKindFor({ slug: 'my-app', category: 'unknown-category' })).toBe(result);
  });

  it('normalises category casing and spaces', () => {
    expect(thumbKindFor({ slug: 'x', category: 'Food Drink' })).toBe('dune');
    expect(thumbKindFor({ slug: 'x', category: 'GAMES' })).toBe('sunset');
  });
});
