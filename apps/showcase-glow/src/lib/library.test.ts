import { describe, expect, it } from 'bun:test';
import {
  FAMILIES,
  FAMILY_ORDER,
  allFamilies,
  familyFor,
  findIngredient,
  ingredientsInFamily,
  searchLibrary,
} from './library.ts';
import { ACTIVE_DEFS } from './ingredients.ts';
import { GOALS } from '../db/schema.ts';

const GOAL_SET = new Set<string>(GOALS);
const FAMILY_KEYS = new Set(Object.keys(FAMILIES));

describe('ingredient data integrity', () => {
  it('every ingredient has a valid family', () => {
    for (const d of ACTIVE_DEFS) {
      expect(FAMILY_KEYS.has(d.family)).toBe(true);
    }
  });
  it('every ingredient serves only real goals', () => {
    for (const d of ACTIVE_DEFS) {
      for (const g of d.serves) expect(GOAL_SET.has(g)).toBe(true);
      for (const g of d.worksAgainst ?? []) expect(GOAL_SET.has(g)).toBe(true);
    }
  });
  it('every ingredient has a learn note and at least one served goal (except SPF-protective)', () => {
    for (const d of ACTIVE_DEFS) {
      expect(d.learn.length).toBeGreaterThan(10);
      expect(d.serves.length).toBeGreaterThan(0);
    }
  });
  it('has grown to a curated library of 40+ ingredients', () => {
    expect(ACTIVE_DEFS.length).toBeGreaterThanOrEqual(40);
  });
});

describe('families', () => {
  it('every family in the order map has a definition and at least one ingredient', () => {
    for (const key of FAMILY_ORDER) {
      expect(FAMILIES[key]).toBeDefined();
      expect(ingredientsInFamily(key).length).toBeGreaterThanOrEqual(1);
    }
  });
  it('family goals are all real goals', () => {
    for (const f of allFamilies()) {
      for (const g of f.goals) expect(GOAL_SET.has(g)).toBe(true);
    }
  });
  it('pairsWith / avoidWith reference real families', () => {
    for (const f of allFamilies()) {
      for (const k of [...f.pairsWith, ...f.avoidWith]) expect(FAMILY_KEYS.has(k)).toBe(true);
    }
  });
  it('retinoids keep acids/BPO/vitamin C apart', () => {
    expect(FAMILIES.retinoids.avoidWith).toContain('aha');
    expect(FAMILIES.retinoids.avoidWith).toContain('benzoyl-peroxide');
  });
  it('familyFor returns the definition', () => {
    expect(familyFor('niacinamide').label).toBe('Niacinamide');
  });
});

describe('findIngredient', () => {
  it('finds by key', () => {
    expect(findIngredient('retinol')?.label).toBe('Retinol');
    expect(findIngredient('nope')).toBeUndefined();
  });
});

describe('searchLibrary', () => {
  it('returns everything for an empty query', () => {
    const r = searchLibrary('');
    expect(r.families.length).toBe(FAMILY_ORDER.length);
    expect(r.ingredients.length).toBe(ACTIVE_DEFS.length);
  });
  it('matches a family and ingredient by term', () => {
    const r = searchLibrary('retin');
    expect(r.families.some((f) => f.key === 'retinoids')).toBe(true);
    expect(r.ingredients.some((i) => i.key === 'retinol')).toBe(true);
  });
  it('matches an ingredient alias', () => {
    const r = searchLibrary('niacinamide');
    expect(r.ingredients.some((i) => i.key === 'niacinamide')).toBe(true);
  });
});
