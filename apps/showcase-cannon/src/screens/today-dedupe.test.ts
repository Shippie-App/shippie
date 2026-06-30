import { describe, it, expect } from 'vitest';
import { uniqueTodayItems } from './NowScreen';
import type { TodayBriefItem } from '../lib/types';

const brief = (over: Partial<TodayBriefItem>): TodayBriefItem => ({
  id: Math.random().toString(36).slice(2),
  category: 'players',
  title: 'Saka signs new deal',
  summary: 's',
  certainty: 'reported',
  source: 'BBC Sport',
  publishedAt: '2026-06-27T10:00:00Z',
  discussionRoom: 'all',
  ...over,
});

describe('uniqueTodayItems', () => {
  it('collapses the same headline even when ids differ (the reported dupe)', () => {
    const out = uniqueTodayItems([
      brief({ id: 'a', title: 'Saka signs new deal', source: 'BBC Sport' }),
      brief({ id: 'b', title: 'SAKA  SIGNS NEW DEAL', source: 'BBC Sport' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.id).toBe('a');
  });

  it('still collapses repeated ids', () => {
    const out = uniqueTodayItems([brief({ id: 'x' }), brief({ id: 'x', title: 'Different headline' })]);
    expect(out).toHaveLength(1);
  });

  it('keeps genuinely distinct headlines', () => {
    const out = uniqueTodayItems([
      brief({ id: 'a', title: 'Saka signs new deal' }),
      brief({ id: 'b', title: 'Saliba ruled out for Sunday' }),
      brief({ id: 'c', title: 'Arteta on the title race' }),
    ]);
    expect(out).toHaveLength(3);
  });
});
