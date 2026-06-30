import { describe, test, expect } from 'bun:test';

import { emptyState, setDayMood, todayLocal } from './store';
import { addIntent } from './coach';
import { initialScreen } from './initial-screen';

describe('initialScreen', () => {
  test('a brand-new user (nothing logged, no path) lands on the check-in', () => {
    expect(initialScreen(emptyState())).toBe('today');
  });

  test('a returning user who already chose a path is undisrupted (lands on path)', () => {
    const withPath = addIntent(emptyState(), 'life', 'rest more gently');
    expect(initialScreen(withPath)).toBe('path');
  });

  test('a returning user who only ever checked in (no path) still lands on the check-in', () => {
    const checkedIn = setDayMood(emptyState(), todayLocal(), 'okay');
    expect(initialScreen(checkedIn)).toBe('today');
  });
});
