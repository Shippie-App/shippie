import { describe, expect, it } from 'bun:test';
import {
  metricDeltas,
  metricScore,
  observations,
  summariseTrend,
  trendSeries,
  weekComposite,
  weeklyLetter,
} from './progress.ts';
import type { Checkin } from '../db/schema.ts';

function checkin(week: number, vals: Partial<Checkin>): Checkin {
  return {
    id: `c${week}`,
    date: `2026-0${Math.min(week, 9)}-01`,
    week,
    redness: 3,
    texture: 3,
    hydration: 3,
    breakouts: 3,
    sensitivity: 3,
    ...vals,
  };
}

describe('metricScore', () => {
  it('maps 1–5 to 20–100 and handles nulls', () => {
    expect(metricScore(1)).toBe(20);
    expect(metricScore(5)).toBe(100);
    expect(metricScore(null)).toBe(0);
    expect(metricScore(undefined)).toBe(0);
  });
  it('clamps out-of-range values', () => {
    expect(metricScore(0)).toBe(20);
    expect(metricScore(9)).toBe(100);
  });
});

describe('weekComposite', () => {
  it('averages the five metric scores', () => {
    expect(weekComposite(checkin(1, {}))).toBe(60); // all 3 → 60
    expect(weekComposite(checkin(1, { redness: 5, texture: 5, hydration: 5, breakouts: 5, sensitivity: 5 }))).toBe(100);
  });
});

describe('trendSeries', () => {
  it('produces one point per check-in with composites', () => {
    const series = trendSeries([checkin(1, {}), checkin(2, { hydration: 4 })]);
    expect(series.length).toBe(2);
    expect(series[0]!.composite).toBe(60);
    expect(series[1]!.perMetric.hydration).toBe(80);
  });
});

describe('metricDeltas', () => {
  it('computes change vs the previous week', () => {
    const deltas = metricDeltas([checkin(1, { hydration: 3 }), checkin(2, { hydration: 4 })]);
    const hydr = deltas.find((d) => d.metric === 'hydration')!;
    expect(hydr.value).toBe(80);
    expect(hydr.delta).toBe(20); // 80 - 60
  });
  it('returns zero deltas for a single week', () => {
    const deltas = metricDeltas([checkin(1, {})]);
    expect(deltas.every((d) => d.delta === 0)).toBe(true);
  });
  it('returns empty for no check-ins', () => {
    expect(metricDeltas([])).toEqual([]);
  });
});

describe('summariseTrend', () => {
  it('identifies the biggest gain and drop', () => {
    const s = summariseTrend([
      checkin(1, { hydration: 3, texture: 3 }),
      checkin(2, { hydration: 5, texture: 2 }),
    ]);
    expect(s.biggestGain!.metric).toBe('hydration');
    expect(s.biggestDrop!.metric).toBe('texture');
    expect(s.weeks).toBe(2);
  });
  it('reports no gain/drop when steady', () => {
    const s = summariseTrend([checkin(1, {}), checkin(2, {})]);
    expect(s.biggestGain).toBeNull();
    expect(s.biggestDrop).toBeNull();
  });
});

describe('observations', () => {
  it('handles the empty case', () => {
    expect(observations([])[0]).toContain('No check-ins');
  });
  it('mentions the strongest gain', () => {
    const obs = observations([checkin(1, {}), checkin(2, { hydration: 5 })]);
    expect(obs.join(' ')).toContain('Hydration');
  });
});

describe('weeklyLetter', () => {
  it('is friendly, deterministic, and non-medical (empty case)', () => {
    expect(weeklyLetter([])).toContain('No check-ins yet');
  });
  it('mentions a dermatologist and the biggest improvement', () => {
    const letter = weeklyLetter([
      checkin(1, {}),
      checkin(2, {}),
      checkin(3, {}),
      checkin(4, { hydration: 5 }),
    ]);
    expect(letter.toLowerCase()).toContain('dermatologist');
    expect(letter.toLowerCase()).toContain('hydration');
  });
  it('is stable across calls (deterministic)', () => {
    const data = [checkin(1, {}), checkin(2, { texture: 4 })];
    expect(weeklyLetter(data)).toBe(weeklyLetter(data));
  });
});
