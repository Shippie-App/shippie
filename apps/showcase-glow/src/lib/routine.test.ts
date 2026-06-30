import { describe, expect, it } from 'bun:test';
import { categoriesForActives, routineItem, stepsForTime } from './routine.ts';
import type { RoutineStep } from '../db/schema.ts';

function step(over: Partial<RoutineStep>): RoutineStep {
  return { id: 'x', name: 'Step', time_of_day: 'am', sort_order: 0, ...over };
}

describe('categoriesForActives', () => {
  it('maps canonical keys to categories', () => {
    expect(categoriesForActives(['retinol', 'glycerin']).sort()).toEqual(['hydration', 'retinoid']);
  });
  it('ignores unknown keys', () => {
    expect(categoriesForActives(['not-a-real-active'])).toEqual([]);
  });
});

describe('routineItem name detection (the conflict bridge)', () => {
  it('detects actives from a hand-typed step name when no actives are stored', () => {
    const bha = routineItem(step({ id: '1', name: 'BHA Exfoliant' }));
    const vitc = routineItem(step({ id: '2', name: 'Vitamin C Serum' }));
    expect(bha.categories).toContain('exfoliating-acid');
    expect(vitc.categories).toContain('vitamin-c');
  });

  it('prefers stored actives and does NOT name-detect when actives exist', () => {
    const item = routineItem(
      step({ id: '3', name: 'Retinol Night Serum', actives_json: JSON.stringify(['niacinamide']) }),
    );
    // stored actives win — retinol from the name is ignored
    expect(item.actives).toEqual(['niacinamide']);
    expect(item.categories).toContain('brightening');
    expect(item.categories).not.toContain('retinoid');
  });

  it('dedupes detected actives', () => {
    const item = routineItem(step({ name: 'Hyaluronic Acid + Sodium Hyaluronate serum' }));
    expect(item.actives.filter((a) => a === 'hyaluronic-acid').length).toBe(1);
  });

  it('yields no categories for a plain cleanser name', () => {
    expect(routineItem(step({ name: 'Gentle Cleanser' })).categories).toEqual([]);
  });
});

describe('stepsForTime', () => {
  const steps = [
    step({ id: 'a', name: 'Cleanser', time_of_day: 'both', sort_order: 0 }),
    step({ id: 'b', name: 'BHA', time_of_day: 'am', sort_order: 1 }),
    step({ id: 'c', name: 'Retinol', time_of_day: 'pm', sort_order: 2 }),
  ];
  it('includes "both" in AM', () => {
    expect(stepsForTime(steps, 'am').map((s) => s.id)).toEqual(['a', 'b']);
  });
  it('includes "both" in PM', () => {
    expect(stepsForTime(steps, 'pm').map((s) => s.id)).toEqual(['a', 'c']);
  });
  it('orders by sort_order', () => {
    const shuffled = [steps[2]!, steps[0]!, steps[1]!];
    expect(stepsForTime(shuffled, 'am').map((s) => s.id)).toEqual(['a', 'b']);
  });
});
