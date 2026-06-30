import { describe, expect, test } from 'vitest';
import { sparkPoints } from './sparkline-utils.js';

describe('sparkPoints — geometry', () => {
  test('returns deterministic, correctly-ordered point string for [0,5,10]', () => {
    const result = sparkPoints([0, 5, 10], 100, 20);
    // Split into coordinate pairs
    const pairs: number[][] = result.trim().split(' ').map((p: string) => p.split(',').map(Number));

    // Exactly 3 points for 3 values
    expect(pairs).toHaveLength(3);

    // First point: x = 0
    expect(pairs[0][0]).toBe(0);
    // Last point: x = 100
    expect(pairs[2][0]).toBe(100);
  });

  test('y is inverted: max value maps to top (y=0), min value maps to bottom (y=h)', () => {
    const result = sparkPoints([0, 5, 10], 100, 20);
    const pairs: number[][] = result.trim().split(' ').map((p: string) => p.split(',').map(Number));

    // value=0 (min) → y should be h=20 (bottom)
    expect(pairs[0][1]).toBeCloseTo(20);
    // value=10 (max) → y should be 0 (top)
    expect(pairs[2][1]).toBeCloseTo(0);
    // value=5 (mid) → y should be h/2=10
    expect(pairs[1][1]).toBeCloseTo(10);
  });

  test('middle x is exactly halfway between 0 and w', () => {
    const result = sparkPoints([0, 5, 10], 100, 20);
    const pairs: number[][] = result.trim().split(' ').map((p: string) => p.split(',').map(Number));
    expect(pairs[1][0]).toBeCloseTo(50);
  });

  test('returns empty string for fewer than 2 values', () => {
    expect(sparkPoints([], 100, 20)).toBe('');
    expect(sparkPoints([42], 100, 20)).toBe('');
  });

  test('handles flat array (all same value) without divide-by-zero', () => {
    const result = sparkPoints([5, 5, 5], 100, 20);
    expect(result).not.toBe('');
    // All y values should equal h (bottom) since range=0, min=max, v-min=0
    const pairs: number[][] = result.trim().split(' ').map((p: string) => p.split(',').map(Number));
    pairs.forEach(([, y]) => expect(y).toBeCloseTo(20));
  });

  test('x coordinates are strictly increasing (left→right)', () => {
    const result = sparkPoints([3, 1, 4, 1, 5, 9], 100, 40);
    const pairs: number[][] = result.trim().split(' ').map((p: string) => p.split(',').map(Number));
    for (let i = 1; i < pairs.length; i++) {
      expect(pairs[i][0]).toBeGreaterThan(pairs[i - 1][0]);
    }
  });
});
