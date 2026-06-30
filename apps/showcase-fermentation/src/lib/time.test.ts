import { describe, expect, it } from 'bun:test';
import { formatRelativeHours, formatDurationHours } from './time.ts';

describe('formatRelativeHours', () => {
  it('returns "now" near zero', () => {
    expect(formatRelativeHours(0)).toBe('now');
    expect(formatRelativeHours(0.05)).toBe('now');
    expect(formatRelativeHours(-0.05)).toBe('now');
  });

  it('formats sub-hour values in minutes with sign', () => {
    expect(formatRelativeHours(0.5)).toBe('+30m');
    expect(formatRelativeHours(-0.5)).toBe('−30m');
  });

  it('formats sub-48h values in decimal hours', () => {
    expect(formatRelativeHours(12)).toBe('+12h');
    expect(formatRelativeHours(-2.5)).toBe('−2.5h');
    expect(formatRelativeHours(47.9)).toBe('+47.9h');
  });

  it('formats >=48h values in days and hours', () => {
    expect(formatRelativeHours(48)).toBe('+2d');
    expect(formatRelativeHours(51)).toBe('+2d 3h');
    expect(formatRelativeHours(-51)).toBe('−2d 3h');
    expect(formatRelativeHours(72)).toBe('+3d');
  });

  it('uses the minus sign (not hyphen) for negatives', () => {
    expect(formatRelativeHours(-30).startsWith('−')).toBe(true);
    expect(formatRelativeHours(-30).startsWith('-')).toBe(false);
  });
});

describe('formatDurationHours', () => {
  it('formats sub-hour as minutes', () => {
    expect(formatDurationHours(0.5)).toBe('30m');
    expect(formatDurationHours(0.25)).toBe('15m');
  });

  it('formats sub-48h as decimal hours', () => {
    expect(formatDurationHours(5)).toBe('5h');
    expect(formatDurationHours(2.5)).toBe('2.5h');
  });

  it('formats >=48h as days and hours', () => {
    expect(formatDurationHours(48)).toBe('2d');
    expect(formatDurationHours(72)).toBe('3d');
    expect(formatDurationHours(75)).toBe('3d 3h');
  });
});
