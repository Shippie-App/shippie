/**
 * Tests for restState — pure helper that classifies the current rest phase.
 * TDD: write tests first, run red, then implement to green.
 */

import { describe, it, expect } from 'bun:test';
import { restState } from './rest-state.ts';

describe('restState', () => {
  it('returns "idle" when not running and remaining equals target (never started)', () => {
    expect(restState({ remaining: 90, target: 90, running: false })).toBe('idle');
  });

  it('returns "resting" when running and time remains', () => {
    expect(restState({ remaining: 45, target: 90, running: true })).toBe('resting');
  });

  it('returns "resting" when running and remaining equals target (just started)', () => {
    expect(restState({ remaining: 90, target: 90, running: true })).toBe('resting');
  });

  it('returns "paused" when not running and some time has passed (remaining < target)', () => {
    expect(restState({ remaining: 40, target: 90, running: false })).toBe('paused');
  });

  it('returns "ready" when remaining is 0 and not running', () => {
    expect(restState({ remaining: 0, target: 90, running: false })).toBe('ready');
  });

  it('returns "ready" even when running is true but remaining is 0 (edge case during setRunning(false))', () => {
    // In practice running becomes false before React re-renders, but guard it.
    expect(restState({ remaining: 0, target: 90, running: true })).toBe('ready');
  });

  it('returns "idle" for default state (90s target, 90s remaining, not running)', () => {
    expect(restState({ remaining: 90, target: 90, running: false })).toBe('idle');
  });
});
