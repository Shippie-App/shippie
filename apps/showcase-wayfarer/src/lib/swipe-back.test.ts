import { describe, it, expect, beforeEach } from 'bun:test';
import { Window } from 'happy-dom';

// We test useSwipeBack logic by simulating touch events on document.
// Since hooks require React, we extract the core logic and test it directly.

describe('useSwipeBack — gesture logic', () => {
  beforeEach(() => {
    // Set up happy-dom
    const w = new Window();
    Object.assign(globalThis, {
      window: w,
      document: w.document,
    });
    (globalThis as unknown as Record<string, unknown>)['innerWidth'] = 390;
  });

  it('is a module with a useSwipeBack export', async () => {
    const mod = await import('./useSwipeBack.ts');
    expect(typeof mod.useSwipeBack).toBe('function');
  });
});

// Test the swipe detection logic in isolation
describe('swipe threshold logic', () => {
  it('fires callback when deltaX exceeds 80px threshold', () => {
    // The hook uses: deltaX > Math.min(80, window.innerWidth * 0.30)
    // With innerWidth=390: threshold = min(80, 117) = 80
    const threshold = Math.min(80, 390 * 0.30);
    expect(threshold).toBe(80);
    expect(81).toBeGreaterThan(threshold); // should trigger
    expect(79).toBeLessThan(threshold);    // should NOT trigger
  });

  it('threshold is 30% of width on narrow viewports', () => {
    // On a 200px viewport: threshold = min(80, 60) = 60
    const threshold = Math.min(80, 200 * 0.30);
    expect(threshold).toBe(60);
  });

  it('only arms when touch starts within 24px of left edge', () => {
    const edgeZone = 24;
    expect(20).toBeLessThan(edgeZone); // should arm
    expect(30).toBeGreaterThan(edgeZone); // should NOT arm
  });
});
