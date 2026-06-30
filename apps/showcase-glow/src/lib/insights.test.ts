import { describe, expect, it } from 'bun:test';
import { deriveInsights } from './insights.ts';
import type { Checkin, Product } from '../db/schema.ts';

function checkin(week: number, all: number, over: Partial<Checkin> = {}): Checkin {
  return {
    id: `c${week}`,
    date: `2026-01-${String(week * 7).padStart(2, '0')}`,
    week,
    redness: all,
    texture: all,
    hydration: all,
    breakouts: all,
    sensitivity: all,
    ...over,
  };
}

function product(over: Partial<Product>): Product {
  return {
    id: over.id ?? 'p1',
    name: over.name ?? 'Serum',
    actives_json: JSON.stringify(['niacinamide']),
    ingredients_json: JSON.stringify(['niacinamide']),
    status: 'active',
    created_at: '2026-01-10T00:00:00.000Z',
    ...over,
  };
}

describe('deriveInsights', () => {
  it('returns nothing with fewer than 2 check-ins', () => {
    expect(deriveInsights([checkin(1, 3)], [product({})])).toEqual([]);
  });

  it('surfaces a positive note when comfort rose strongly after adding a product', () => {
    const checkins = [checkin(1, 2), checkin(2, 5)]; // 40 → 100, +60
    const got = deriveInsights(checkins, [product({ id: 'px', name: 'Ceramide Cream' })]);
    expect(got.some((i) => i.tone === 'positive' && i.text.includes('Ceramide Cream'))).toBe(true);
    expect(got[0]!.text.toLowerCase()).toContain('may be related');
  });

  it('surfaces a watch note when comfort dropped strongly', () => {
    const checkins = [checkin(1, 5), checkin(2, 2)]; // 100 → 40, -60
    const got = deriveInsights(checkins, [product({ id: 'py', name: 'New Acid' })]);
    expect(got.some((i) => i.tone === 'watch')).toBe(true);
  });

  it('does not fire on a small change', () => {
    const checkins = [checkin(1, 3), checkin(2, 3, { hydration: 4 })]; // tiny move
    expect(deriveInsights(checkins, [product({})])).toEqual([]);
  });

  it('ignores products added before tracking began', () => {
    const checkins = [checkin(1, 2), checkin(2, 5)];
    const old = product({ id: 'old', name: 'Old Serum', created_at: '2025-06-01T00:00:00.000Z' });
    expect(deriveInsights(checkins, [old])).toEqual([]);
  });

  it('does NOT cite a long-ago product for a recent week-over-week jump', () => {
    // 6 weeks flat (60), then a +20 jump only in the final week.
    const checkins = [checkin(1, 3), checkin(2, 3), checkin(3, 3), checkin(4, 3), checkin(5, 3), checkin(6, 4)];
    const oldProduct = product({ id: 'wk1', name: 'Week 1 Serum', created_at: '2026-01-07T00:00:00.000Z' });
    // Added back in week 1 — outside the week5→6 window the delta measures.
    expect(deriveInsights(checkins, [oldProduct])).toEqual([]);
  });

  it('cites a product added within the measured window', () => {
    const checkins = [checkin(1, 3), checkin(2, 3), checkin(3, 3), checkin(4, 3), checkin(5, 3), checkin(6, 4)];
    const fresh = product({ id: 'wk6', name: 'New Serum', created_at: '2026-02-01T00:00:00.000Z' });
    const got = deriveInsights(checkins, [fresh]);
    expect(got.some((i) => i.tone === 'positive' && i.text.includes('New Serum'))).toBe(true);
  });

  it('caps at two insights', () => {
    const checkins = [checkin(1, 5), checkin(2, 2, { texture: 1 })];
    const fragranced = product({ id: 'f', name: 'Scented Oil', ingredients_json: JSON.stringify(['parfum', 'limonene']), actives_json: JSON.stringify(['squalane']) });
    const got = deriveInsights(checkins, [fragranced]);
    expect(got.length).toBeLessThanOrEqual(2);
  });
});
