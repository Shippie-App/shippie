import { describe, it, expect } from 'vitest';
import { classifyEdgeSwipe } from './useEdgeSwipe';

describe('classifyEdgeSwipe', () => {
  it('fires when a drag starts near the left edge and travels right far enough', () => {
    expect(classifyEdgeSwipe({ startX: 12, endX: 120, dy: 10, width: 390 })).toBe(true);
  });
  it('ignores drags that start away from the edge', () => {
    expect(classifyEdgeSwipe({ startX: 100, endX: 220, dy: 10, width: 390 })).toBe(false);
  });
  it('ignores mostly-vertical drags (a scroll, not a back)', () => {
    expect(classifyEdgeSwipe({ startX: 10, endX: 60, dy: 90, width: 390 })).toBe(false);
  });
  it('ignores a diagonal drag that clears the travel threshold but is too vertical', () => {
    // travel = 112 > threshold (97.5), but dy (100) exceeds travel/2 (56) — exercises the dy guard.
    expect(classifyEdgeSwipe({ startX: 8, endX: 120, dy: 100, width: 390 })).toBe(false);
  });
  it('ignores a too-short travel', () => {
    expect(classifyEdgeSwipe({ startX: 8, endX: 40, dy: 5, width: 390 })).toBe(false);
  });
});
