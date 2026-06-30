import { describe, expect, it } from 'bun:test';
import { checkConflicts, countBySeverity, topConflict, type RoutineItem } from './conflicts.ts';

function item(id: string, name: string, categories: RoutineItem['categories'], actives: string[] = [], flags: RoutineItem['flags'] = []): RoutineItem {
  return { id, name, categories, actives, flags };
}

describe('checkConflicts', () => {
  it('flags retinoid + exfoliating acid as a caution with an alternate-nights suggestion', () => {
    const conflicts = checkConflicts([
      item('1', 'Retinol Serum', ['retinoid'], ['retinol']),
      item('2', 'AHA Toner', ['exfoliating-acid'], ['glycolic-acid']),
    ]);
    const c = conflicts.find((x) => x.title.includes('Retinoid'));
    expect(c).toBeDefined();
    expect(c!.severity).toBe('caution');
    expect(c!.suggestion.toLowerCase()).toContain('alternate');
  });

  it('flags the same active stacked twice as a HARD conflict', () => {
    const conflicts = checkConflicts([
      item('1', 'Retinol A', ['retinoid'], ['retinol']),
      item('2', 'Retinol B', ['retinoid'], ['retinol']),
    ]);
    const hard = conflicts.find((c) => c.severity === 'hard');
    expect(hard).toBeDefined();
    expect(hard!.itemIds.sort()).toEqual(['1', '2']);
  });

  it('combines multiple shared active keys for the same product pair into one conflict', () => {
    const conflicts = checkConflicts([
      item('1', 'Serum A', ['hydration', 'brightening', 'barrier'], ['glycerin', 'niacinamide', 'squalane']),
      item('2', 'Serum B', ['hydration', 'brightening', 'barrier'], ['glycerin', 'niacinamide', 'squalane']),
    ]);
    const hard = conflicts.filter((c) => c.title === 'Same active stacked');
    expect(hard).toHaveLength(1);
    expect(hard[0]!.detail).toContain('Glycerin');
    expect(hard[0]!.detail).toContain('Niacinamide');
    expect(hard[0]!.detail).toContain('Squalane');
    expect(hard[0]!.itemIds.sort()).toEqual(['1', '2']);
  });

  it('flags multiple different exfoliating acids as caution', () => {
    const conflicts = checkConflicts([
      item('1', 'Glycolic', ['exfoliating-acid'], ['glycolic-acid']),
      item('2', 'Salicylic', ['exfoliating-acid'], ['salicylic-acid']),
    ]);
    expect(conflicts.some((c) => c.title.includes('Multiple exfoliating'))).toBe(true);
  });

  it('flags benzoyl peroxide + retinoid', () => {
    const conflicts = checkConflicts([
      item('1', 'BPO', ['benzoyl-peroxide'], ['benzoyl-peroxide']),
      item('2', 'Retinal', ['retinoid'], ['retinal']),
    ]);
    expect(conflicts.some((c) => c.title.includes('Benzoyl peroxide + retinoid'))).toBe(true);
  });

  it('flags vitamin C + acid, and tailors copy for sensitive skin', () => {
    const items = [
      item('1', 'Vit C', ['vitamin-c'], ['ascorbic-acid']),
      item('2', 'AHA', ['exfoliating-acid'], ['glycolic-acid']),
    ];
    const normal = checkConflicts(items);
    const sensitive = checkConflicts(items, { sensitive: true });
    expect(normal.some((c) => c.title.includes('Vitamin C'))).toBe(true);
    expect(sensitive.find((c) => c.title.includes('Vitamin C'))!.detail.toLowerCase()).toContain('sensitive');
  });

  it('only flags fragrance for sensitive profiles', () => {
    const items = [item('1', 'Scented Cream', ['hydration'], ['glycerin'], ['fragrance'])];
    expect(checkConflicts(items).some((c) => c.title.includes('Fragrance'))).toBe(false);
    expect(checkConflicts(items, { sensitive: true }).some((c) => c.title.includes('Fragrance'))).toBe(true);
    expect(checkConflicts(items, { sensitive: true }).find((c) => c.title.includes('Fragrance'))!.detail).toContain('Fragrance is');
  });

  it('keeps essential-oil-only reactive-skin copy specific', () => {
    const conflicts = checkConflicts(
      [item('1', 'Botanical Oil', ['barrier'], ['squalane'], ['essential-oil'])],
      { sensitive: true },
    );
    const caution = conflicts.find((c) => c.title.includes('Essential oils'));
    expect(caution).toBeDefined();
    expect(caution!.detail).toContain('Essential oils are');
    expect(caution!.detail).not.toContain('Fragrance and');
  });

  it('returns nothing for a clean routine', () => {
    const conflicts = checkConflicts([
      item('1', 'Cleanser', []),
      item('2', 'Moisturiser', ['barrier'], ['ceramide']),
      item('3', 'SPF', []),
    ]);
    expect(conflicts).toEqual([]);
  });

  it('orders hard conflicts before cautions', () => {
    const conflicts = checkConflicts([
      item('1', 'Retinol A', ['retinoid'], ['retinol']),
      item('2', 'Retinol B', ['retinoid'], ['retinol']),
      item('3', 'AHA', ['exfoliating-acid'], ['glycolic-acid']),
    ]);
    expect(conflicts[0]!.severity).toBe('hard');
    expect(topConflict(conflicts)!.severity).toBe('hard');
    const counts = countBySeverity(conflicts);
    expect(counts.hard).toBeGreaterThanOrEqual(1);
    expect(counts.caution).toBeGreaterThanOrEqual(1);
  });
});
