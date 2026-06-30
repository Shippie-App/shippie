import { describe, expect, it } from 'vitest';

import { humanizeTtl, splitDropKey } from './humanize-ttl';

const NOW = Date.parse('2026-06-18T12:00:00Z');
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('humanizeTtl', () => {
  it('renders whole hours under a day', () => {
    expect(humanizeTtl(iso(HOUR), NOW)).toBe('1 hour');
    expect(humanizeTtl(iso(6 * HOUR), NOW)).toBe('6 hours');
    expect(humanizeTtl(iso(23 * HOUR), NOW)).toBe('23 hours');
  });

  it('rounds partial hours to the nearest whole hour (min 1)', () => {
    expect(humanizeTtl(iso(90 * 60_000), NOW)).toBe('2 hours'); // 1.5h → 2
    expect(humanizeTtl(iso(5 * 60_000), NOW)).toBe('1 hour'); // 5min → 1
  });

  it('renders exactly 24h in hours (the mockup default reads "24 hours")', () => {
    expect(humanizeTtl(iso(24 * HOUR), NOW)).toBe('24 hours');
  });

  it('renders whole days past a day', () => {
    expect(humanizeTtl(iso(7 * DAY), NOW)).toBe('7 days');
    expect(humanizeTtl(iso(30 * DAY), NOW)).toBe('30 days');
    expect(humanizeTtl(iso(26 * HOUR), NOW)).toBe('1 day');
  });

  it('rounds partial days to the nearest whole day', () => {
    expect(humanizeTtl(iso(36 * HOUR), NOW)).toBe('2 days'); // 1.5d → 2
    expect(humanizeTtl(iso(50 * HOUR), NOW)).toBe('2 days'); // ~2.08d → 2
  });

  it('returns "soon" for a missing or past expiry', () => {
    expect(humanizeTtl(null, NOW)).toBe('soon');
    expect(humanizeTtl(undefined, NOW)).toBe('soon');
    expect(humanizeTtl('not-a-date', NOW)).toBe('soon');
    expect(humanizeTtl(iso(-HOUR), NOW)).toBe('soon');
  });
});

describe('splitDropKey', () => {
  it('splits the url at #key= keeping the fragment in key', () => {
    expect(splitDropKey('https://shippie.app/d/ab12#key=k7q9')).toEqual({
      prefix: 'https://shippie.app/d/ab12',
      key: '#key=k7q9',
    });
  });

  it('returns the whole url as prefix with empty key when there is no fragment', () => {
    expect(splitDropKey('https://shippie.app/d/ab12')).toEqual({
      prefix: 'https://shippie.app/d/ab12',
      key: '',
    });
  });
});
