import { describe, it, expect } from 'vitest';
import { dedupeNewsItems } from './feeds';
import type { NewsItem } from './types';

const item = (over: Partial<NewsItem>): NewsItem => ({
  id: Math.random().toString(36).slice(2),
  title: 'Arsenal sign striker',
  summary: 's', url: 'https://bbc.co.uk/a', source: 'BBC', publishedAt: '2026-06-27T10:00:00Z',
  ...over,
});

describe('dedupeNewsItems', () => {
  it('collapses same-title same-source duplicates to the first', () => {
    const out = dedupeNewsItems([
      item({ id: 'a', title: 'Arsenal sign striker', source: 'BBC' }),
      item({ id: 'b', title: 'ARSENAL  SIGN STRIKER', source: 'bbc.co.uk' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.id).toBe('a');
  });
  it('keeps distinct titles and distinct sources', () => {
    const out = dedupeNewsItems([
      item({ id: 'a', title: 'Striker signs', source: 'BBC' }),
      item({ id: 'b', title: 'Keeper signs', source: 'BBC' }),
      item({ id: 'c', title: 'Striker signs', source: 'Guardian' }),
    ]);
    expect(out).toHaveLength(3);
  });
});
