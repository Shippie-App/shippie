import { describe, expect, it } from 'vitest';
import { compShort, dayOfWeek, fixtureDateParts, kickoffLabel, monthOf } from './matchday';
import type { Fixture } from './types';

const fix = (kickoffUtc: string): Fixture =>
  ({ id: 'x', kickoffUtc, comp: 'PL', opponent: 'Z', opponentShort: 'Z', venue: 'H', status: 'scheduled' }) as unknown as Fixture;

describe('matchday — date guards', () => {
  it('fixtureDateParts returns real day/month for a valid kickoff', () => {
    const { day, mon } = fixtureDateParts(fix('2026-08-16T14:00:00Z'));
    expect(day).toBe('16');
    expect(mon).toBe('Aug');
  });

  it('fixtureDateParts returns empty strings (no "NaN"/"Invalid Date") on a malformed kickoff', () => {
    const { day, mon } = fixtureDateParts(fix('not-a-date'));
    expect(day).toBe('');
    expect(mon).toBe('');
    // Matches its guarded siblings.
    expect(kickoffLabel('not-a-date')).toBe('');
    expect(monthOf('not-a-date')).toBe('');
  });
});

describe('matchday — dayOfWeek', () => {
  it('returns a 3-letter weekday for a valid ISO kickoff', () => {
    // 2026-08-15T19:00:00Z is a Saturday in UTC (and in any reasonable TZ for this test)
    const dow = dayOfWeek('2026-08-15T19:00:00Z');
    // Must be exactly a 3-letter English weekday abbreviation
    expect(dow).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/);
    expect(dow.length).toBe(3);
  });

  it('returns empty string for an invalid date', () => {
    expect(dayOfWeek('not-a-date')).toBe('');
    expect(dayOfWeek('')).toBe('');
  });
});

describe('matchday — compShort friendly support', () => {
  it('compShort maps Friendly to PSF', () => {
    expect(compShort('Friendly')).toBe('PSF');
  });

  it('compShort still maps known comps correctly', () => {
    expect(compShort('Premier League')).toBe('PL');
    expect(compShort('Champions League')).toBe('UCL');
    expect(compShort('Community Shield')).toBe('Shield');
  });

  it('compShort returns the raw string for an unknown comp', () => {
    expect(compShort('Unknown Cup')).toBe('Unknown Cup');
  });
});
