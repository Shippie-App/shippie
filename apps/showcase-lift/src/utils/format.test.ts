import { describe, expect, it } from 'bun:test';
import { formatTonnage, pluralize } from './format.ts';

describe('formatTonnage', () => {
  it('shows small tonnage raw (no "0k" bug)', () => {
    expect(formatTonnage(38)).toBe('38');
    expect(formatTonnage(0)).toBe('0');
    expect(formatTonnage(950)).toBe('950');
    expect(formatTonnage(999)).toBe('999');
  });

  it('abbreviates at >= 1000 with up to one decimal', () => {
    expect(formatTonnage(1000)).toBe('1k');
    expect(formatTonnage(1500)).toBe('1.5k');
    expect(formatTonnage(2000)).toBe('2k');
    expect(formatTonnage(12345)).toBe('12.3k');
  });

  it('rounds non-integer small values', () => {
    expect(formatTonnage(37.6)).toBe('38');
    expect(formatTonnage(0.4)).toBe('0');
  });

  it('handles the exact boundary cleanly', () => {
    expect(formatTonnage(1049)).toBe('1k'); // 1.049 -> 1.0 -> "1k"
    expect(formatTonnage(1050)).toBe('1.1k'); // 1.05 -> rounds to 1.1
  });
});

describe('pluralize', () => {
  it('singular at 1', () => {
    expect(pluralize(1, 'exercise')).toBe('1 exercise');
    expect(pluralize(1, 'set')).toBe('1 set');
  });

  it('plural otherwise (default +s)', () => {
    expect(pluralize(0, 'set')).toBe('0 sets');
    expect(pluralize(3, 'exercise')).toBe('3 exercises');
  });

  it('supports an explicit irregular plural', () => {
    expect(pluralize(1, 'entry', 'entries')).toBe('1 entry');
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
  });
});
