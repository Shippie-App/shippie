/**
 * Tests for the cross-app feature-gate seam.
 *
 * Verifies the flag default, the test-only override, and reset behaviour.
 * Other test files import `__setCrossAppEnabled` to toggle the gate and
 * MUST add `afterEach(() => __setCrossAppEnabled(false))` to restore
 * the off-by-default state between tests.
 */
import { describe, expect, test } from 'vitest';
import {
  CROSS_APP_ENABLED,
  crossAppEnabled,
  __setCrossAppEnabled,
} from './cross-app-config';

describe('cross-app-config', () => {
  test('CROSS_APP_ENABLED shipped default is false', () => {
    expect(CROSS_APP_ENABLED).toBe(false);
  });

  test('crossAppEnabled() returns false by default', () => {
    expect(crossAppEnabled()).toBe(false);
  });

  test('__setCrossAppEnabled(true) makes crossAppEnabled() return true', () => {
    __setCrossAppEnabled(true);
    expect(crossAppEnabled()).toBe(true);
    // reset
    __setCrossAppEnabled(false);
  });

  test('__setCrossAppEnabled(false) resets crossAppEnabled() to false', () => {
    __setCrossAppEnabled(true);
    __setCrossAppEnabled(false);
    expect(crossAppEnabled()).toBe(false);
  });
});
