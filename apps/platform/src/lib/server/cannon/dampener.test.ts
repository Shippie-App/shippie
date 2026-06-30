import { describe, expect, test } from 'vitest';
import { DAMPENER, playerUnderHeat } from './index';

const names = ['Saka', 'Rice', 'Ødegaard'];

describe('playerUnderHeat — pile-on detection', () => {
  test('flags a player named in >= threshold takes within the window', () => {
    const now = 1_000_000;
    const recent = Array.from({ length: DAMPENER.threshold }, (_, i) => ({
      text: `Saka was poor ${i}`,
      created_at: now - i * 1000,
    }));
    expect(playerUnderHeat(recent, names, now)).toBe('Saka');
  });

  test('returns null when no single player crosses the threshold', () => {
    expect(playerUnderHeat([{ text: 'Rice good', created_at: 1 }], names, 2)).toBeNull();
  });

  test('ignores mentions older than the window', () => {
    const now = 5_000_000;
    const recent = Array.from({ length: DAMPENER.threshold }, (_, i) => ({
      text: `Saka ${i}`,
      created_at: now - DAMPENER.windowMs - i * 1000, // all outside the window
    }));
    expect(playerUnderHeat(recent, names, now)).toBeNull();
  });

  test('spread mentions across players do not trip it', () => {
    const now = 1000;
    const recent = [
      { text: 'Saka', created_at: now },
      { text: 'Rice', created_at: now },
      { text: 'Ødegaard', created_at: now },
      { text: 'Saka', created_at: now },
    ];
    expect(playerUnderHeat(recent, names, now)).toBeNull();
  });
});
