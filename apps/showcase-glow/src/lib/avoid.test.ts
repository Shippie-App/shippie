import { describe, expect, it } from 'bun:test';
import { matchAvoid, targetFromActives, targetFromKeys, avoidKeySet, toggleAvoid } from './avoid.ts';
import { detectActives, parseIngredients } from './ingredients.ts';
import type { AvoidItem } from '../db/schema.ts';

function target(raw: string) {
  const ings = parseIngredients(raw);
  return targetFromActives(detectActives(ings), ings);
}

const avoidRetinol: AvoidItem = { kind: 'ingredient', value: 'retinol', label: 'Retinol' };
const avoidFragranceFamily: AvoidItem = { kind: 'family', value: 'retinoids', label: 'Retinoids' };
const avoidCustom: AvoidItem = { kind: 'custom', value: 'sodium lauryl sulfate', label: 'SLS' };

describe('matchAvoid', () => {
  it('matches a specific ingredient by key', () => {
    const m = matchAvoid(target('Aqua, Retinol, Squalane'), [avoidRetinol]);
    expect(m.length).toBe(1);
    expect(m[0]!.trigger).toBe('Retinol');
  });

  it('matches a whole family', () => {
    const m = matchAvoid(target('Aqua, Retinaldehyde'), [avoidFragranceFamily]);
    expect(m.length).toBe(1);
  });

  it('matches a free-typed custom term by ingredient name', () => {
    const m = matchAvoid(target('Aqua, Sodium Lauryl Sulfate, Glycerin'), [avoidCustom]);
    expect(m.length).toBe(1);
    expect(m[0]!.trigger).toBe('sodium lauryl sulfate');
  });

  it('returns nothing when clean', () => {
    expect(matchAvoid(target('Aqua, Glycerin, Ceramide NP'), [avoidRetinol, avoidCustom])).toEqual([]);
  });

  it('works from canonical keys (routine step)', () => {
    const m = matchAvoid(targetFromKeys(['retinol'], ['Retinol Night Serum']), [avoidRetinol]);
    expect(m.length).toBe(1);
  });
});

describe('avoidKeySet', () => {
  it('includes ingredient + family keys, excludes custom', () => {
    const set = avoidKeySet([avoidRetinol, avoidFragranceFamily, avoidCustom]);
    expect(set.has('ingredient:retinol')).toBe(true);
    expect(set.has('family:retinoids')).toBe(true);
    expect([...set].some((k) => k.startsWith('custom'))).toBe(false);
  });
});

describe('toggleAvoid', () => {
  it('adds then removes', () => {
    const once = toggleAvoid([], avoidRetinol);
    expect(once.length).toBe(1);
    const twice = toggleAvoid(once, avoidRetinol);
    expect(twice.length).toBe(0);
  });
});
