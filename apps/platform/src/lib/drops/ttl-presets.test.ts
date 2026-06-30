import { describe, expect, it } from 'vitest';
import { ttlPresetsFor, clampCustomDays } from './ttl-presets';

describe('ttl presets', () => {
  it('offers long presets only within the cap', () => {
    const anon = ttlPresetsFor(24).map((p) => p.hours);
    expect(anon).toEqual([1, 24]);
    const authed = ttlPresetsFor(9600).map((p) => p.hours);
    expect(authed).toContain(168);   // 7d
    expect(authed).toContain(2160);  // 90d
    expect(authed).toContain(8760);  // 365d
  });
  it('clamps a custom day count to the cap', () => {
    expect(clampCustomDays(500, 9600)).toBe(400); // 9600h = 400d
    expect(clampCustomDays(0, 9600)).toBe(1);
  });
});
