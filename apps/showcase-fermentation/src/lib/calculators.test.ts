import { describe, expect, it } from 'bun:test';
import {
  bakersWeights,
  desiredDoughWaterTemp,
  frictionFactor,
  brineSalt,
  beerAbvAndAttenuation,
} from './calculators.ts';

describe('bakersWeights', () => {
  it('computes weights as % of flour', () => {
    const w = bakersWeights({ flour: 700, hydration: 78, saltPct: 2.1, starterPct: 20 });
    expect(w.flour).toBe(700);
    expect(w.water).toBe(546); // 700 * 0.78
    expect(w.salt).toBe(14.7); // 700 * 0.021
    expect(w.starter).toBe(140); // 700 * 0.20
    expect(w.total).toBe(1401); // 700 + 546 + 14.7 + 140 = 1400.7 → 1401
  });
});

describe('desiredDoughWaterTemp', () => {
  it('computes water temp = ddt*3 - room - flour - friction', () => {
    expect(
      desiredDoughWaterTemp({ ddt: 25, roomTemp: 22, flourTemp: 22, frictionFactor: 0 }),
    ).toBe(31); // 75 - 22 - 22 - 0
  });

  it('accounts for friction factor', () => {
    expect(
      desiredDoughWaterTemp({ ddt: 25, roomTemp: 22, flourTemp: 22, frictionFactor: 5 }),
    ).toBe(26);
  });

  it('maps mixing methods to friction factors', () => {
    expect(frictionFactor('hand')).toBe(0);
    expect(frictionFactor('stand')).toBe(3);
    expect(frictionFactor('spiral')).toBe(5);
  });
});

describe('brineSalt', () => {
  it('computes salt and actual salinity', () => {
    const r = brineSalt({ vegetableWeight: 800, waterWeight: 1000, salinityPct: 3.5 });
    expect(r.salt).toBe(63); // (1800) * 0.035 = 63
    expect(r.totalBrine).toBe(1063); // 1000 + 63
    expect(r.actualSalinity).toBe(5.9); // 63 / 1063 * 100 = 5.927 → 5.9
  });
});

describe('beerAbvAndAttenuation', () => {
  it('computes abv, attenuation, points', () => {
    const r = beerAbvAndAttenuation({ og: 1.052, fg: 1.01 });
    expect(r.abv).toBe(5.5); // (0.042) * 131.25 = 5.5125 → 5.5
    expect(r.attenuation).toBe(80.8); // 0.042 / 0.052 * 100 = 80.769 → 80.8
    expect(r.points).toBe(42); // 0.042 * 1000
  });
});
