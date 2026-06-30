// palate. — Capture screen pure-helper tests

import { describe, it, expect } from 'bun:test';
import { canImportUrl } from './Capture.tsx';

describe('canImportUrl', () => {
  it('returns true when online', () => {
    expect(canImportUrl(true)).toBe(true);
  });

  it('returns false when offline', () => {
    expect(canImportUrl(false)).toBe(false);
  });
});
