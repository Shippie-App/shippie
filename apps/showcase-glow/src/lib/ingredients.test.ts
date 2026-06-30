import { describe, expect, it } from 'bun:test';
import {
  activeCategories,
  detectActives,
  detectFlags,
  hasStrongExfoliant,
  normalizeIngredient,
  parseIngredients,
} from './ingredients.ts';

describe('normalizeIngredient', () => {
  it('lowercases, trims, and strips percentages + parentheticals', () => {
    expect(normalizeIngredient('  Niacinamide 10% ')).toBe('niacinamide');
    expect(normalizeIngredient('Salicylic Acid (BHA)')).toBe('salicylic acid');
    expect(normalizeIngredient('1. Glycolic Acid.')).toBe('glycolic acid');
  });
});

describe('parseIngredients', () => {
  it('splits on commas and newlines and dedupes', () => {
    const out = parseIngredients('Water, Glycerin\nNiacinamide; Glycerin');
    expect(out).toEqual(['water', 'glycerin', 'niacinamide']);
  });
  it('returns empty for blank input', () => {
    expect(parseIngredients('')).toEqual([]);
    expect(parseIngredients('   ')).toEqual([]);
  });
});

describe('detectActives', () => {
  it('detects retinoids, acids, vitamin C, and barrier actives', () => {
    const ings = parseIngredients('Aqua, Retinol, Glycolic Acid, Ascorbic Acid, Ceramide NP, Niacinamide');
    const keys = detectActives(ings).map((a) => a.key).sort();
    expect(keys).toContain('retinol');
    expect(keys).toContain('glycolic-acid');
    expect(keys).toContain('ascorbic-acid');
    expect(keys).toContain('ceramide');
    expect(keys).toContain('niacinamide');
  });
  it('does not false-match "pha" inside "alpha arbutin"', () => {
    const ings = parseIngredients('Alpha Arbutin, Water');
    const keys = detectActives(ings).map((a) => a.key);
    expect(keys).toContain('alpha-arbutin');
    expect(keys).not.toContain('pha');
  });
  it('dedupes the same active appearing twice', () => {
    const ings = parseIngredients('Hyaluronic Acid, Sodium Hyaluronate');
    const haCount = detectActives(ings).filter((a) => a.key === 'hyaluronic-acid').length;
    expect(haCount).toBe(1);
  });
});

describe('activeCategories', () => {
  it('returns the unique set of categories present', () => {
    const cats = activeCategories(parseIngredients('Retinol, Glycerin')).sort();
    expect(cats).toEqual(['hydration', 'retinoid']);
  });
});

describe('hasStrongExfoliant', () => {
  it('flags glycolic + salicylic + L-ascorbic as strong', () => {
    expect(hasStrongExfoliant(parseIngredients('Glycolic Acid'))).toBe(true);
    expect(hasStrongExfoliant(parseIngredients('Salicylic Acid'))).toBe(true);
    expect(hasStrongExfoliant(parseIngredients('Ascorbic Acid'))).toBe(true);
  });
  it('does not flag gentle lactic / mandelic as strong', () => {
    expect(hasStrongExfoliant(parseIngredients('Lactic Acid'))).toBe(false);
    expect(hasStrongExfoliant(parseIngredients('Mandelic Acid'))).toBe(false);
  });
});

describe('detectFlags', () => {
  it('flags fragrance and essential oils', () => {
    const flags = detectFlags(['Aqua', 'Parfum', 'Limonene', 'Lavender Oil']);
    const kinds = flags.map((f) => f.kind);
    expect(kinds).toContain('fragrance');
    expect(kinds).toContain('essential-oil');
  });
  it('flags drying alcohol but not fatty alcohols', () => {
    expect(detectFlags(['Alcohol Denat']).some((f) => f.kind === 'drying-alcohol')).toBe(true);
    expect(detectFlags(['Cetyl Alcohol']).some((f) => f.kind === 'drying-alcohol')).toBe(false);
    expect(detectFlags(['Cetearyl Alcohol']).some((f) => f.kind === 'drying-alcohol')).toBe(false);
  });
  it('flags a high-strength acid from a percentage near an acid', () => {
    expect(detectFlags(['Glycolic Acid 10%']).some((f) => f.kind === 'high-strength-acid')).toBe(true);
    expect(detectFlags(['Lactic Acid 5%']).some((f) => f.kind === 'high-strength-acid')).toBe(false);
  });
  it('dedupes repeated flag kinds', () => {
    const flags = detectFlags(['Parfum', 'Fragrance']);
    expect(flags.filter((f) => f.kind === 'fragrance').length).toBe(1);
  });
});
