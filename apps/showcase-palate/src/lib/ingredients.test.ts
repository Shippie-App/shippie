/**
 * palate. — ingredients.ts unit tests
 *
 * Covers: canonicalize (synonym match, descriptor stripping, US/UK variants,
 * unknown fallback) and convertQty (mass↔mass, volume↔volume, mass↔volume via
 * density, null for piece/unknown).
 */

import { describe, it, expect } from 'bun:test';
import {
  canonicalize,
  convertQty,
  LEXICON,
  getIngredient,
  TSP_ML,
  TBSP_ML,
  CUP_ML,
  FLOZ_ML,
} from './ingredients.ts';

// ── LEXICON sanity ──────────────────────────────────────────────────────────

describe('LEXICON', () => {
  it('contains a useful number of curated ingredients', () => {
    expect(LEXICON.length).toBeGreaterThanOrEqual(150);
  });

  it('has unique ids', () => {
    const ids = LEXICON.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('only uses known aisle categories', () => {
    const aisles = new Set([
      'produce', 'dairy-eggs', 'meat', 'seafood', 'bakery', 'dry-goods',
      'spices', 'canned', 'condiments', 'baking', 'frozen', 'beverages', 'other',
    ]);
    for (const e of LEXICON) {
      expect(aisles.has(e.category)).toBe(true);
    }
  });

  it('keeps flour in the lexicon with a density (load-bearing for merges)', () => {
    const flour = getIngredient('flour');
    expect(flour).toBeDefined();
    expect(typeof flour!.densityGPerMl).toBe('number');
  });
});

// ── canonicalize ────────────────────────────────────────────────────────────

describe('canonicalize', () => {
  it('matches a plain ingredient by id', () => {
    const c = canonicalize('flour');
    expect(c.matched).toBe(true);
    expect(c.id).toBe('flour');
    expect(c.category).toBe('dry-goods');
  });

  it('matches a synonym (garlic clove → garlic)', () => {
    expect(canonicalize('garlic clove').id).toBe('garlic');
    expect(canonicalize('garlic cloves').id).toBe('garlic');
    expect(canonicalize('garlic').id).toBe('garlic');
  });

  it('strips prep descriptors (minced/diced/chopped/fresh/large)', () => {
    expect(canonicalize('minced garlic').id).toBe('garlic');
    expect(canonicalize('2 cloves garlic, finely minced').id).toBe('garlic');
    expect(canonicalize('fresh basil leaves').id).toBe('basil');
    expect(canonicalize('large yellow onion, diced').id).toBe('onion');
  });

  it('strips a leading quantity and parenthetical', () => {
    expect(canonicalize('200 g flour').id).toBe('flour');
    expect(canonicalize('1 1/2 cups sugar').id).toBe('sugar');
    expect(canonicalize('butter (softened)').id).toBe('butter');
  });

  it('handles US/UK variants to the same canonical id', () => {
    expect(canonicalize('cilantro').id).toBe(canonicalize('coriander').id);
    expect(canonicalize('eggplant').id).toBe(canonicalize('aubergine').id);
    expect(canonicalize('zucchini').id).toBe(canonicalize('courgette').id);
    expect(canonicalize('scallion').id).toBe(canonicalize('spring onion').id);
    expect(canonicalize('green onion').id).toBe(canonicalize('spring onion').id);
    expect(canonicalize('all-purpose flour').id).toBe(canonicalize('plain flour').id);
    expect(canonicalize('confectioners sugar').id).toBe(canonicalize('icing sugar').id);
    expect(canonicalize('heavy cream').id).toBe(canonicalize('double cream').id);
    expect(canonicalize('chickpeas').id).toBe(canonicalize('garbanzo beans').id);
  });

  it('singularizes a trailing plural', () => {
    expect(canonicalize('eggs').id).toBe('egg');
    expect(canonicalize('tomatoes').id).toBe('tomato');
    expect(canonicalize('carrots').id).toBe('carrot');
  });

  it('falls back gracefully for an unknown ingredient (never throws / never drops the token)', () => {
    const c = canonicalize('quux berry blast');
    expect(c.matched).toBe(false);
    expect(c.category).toBe('other');
    expect(c.id).toBe('quux-berry-blast');
    expect(c.display).toBe('quux berry blast');
  });

  it('preserves original display text trimmed', () => {
    expect(canonicalize('  Smoked Paprika  ').display).toBe('Smoked Paprika');
  });

  it('never throws on empty / whitespace input', () => {
    expect(() => canonicalize('')).not.toThrow();
    expect(canonicalize('   ').matched).toBe(false);
  });

  it('exposes defaultUnit / density on a matched staple', () => {
    const c = canonicalize('plain flour');
    expect(c.matched).toBe(true);
    expect(typeof c.densityGPerMl).toBe('number');
  });
});

// ── convertQty ──────────────────────────────────────────────────────────────

describe('convertQty', () => {
  it('returns identity when from === to', () => {
    expect(convertQty(250, 'g', 'g')).toBe(250);
    expect(convertQty(3, 'cup', 'cup')).toBe(3);
  });

  it('converts within mass (g ↔ kg ↔ oz ↔ lb)', () => {
    expect(convertQty(1, 'kg', 'g')).toBeCloseTo(1000, 6);
    expect(convertQty(500, 'g', 'kg')).toBeCloseTo(0.5, 6);
    expect(convertQty(1, 'oz', 'g')).toBeCloseTo(28.3495, 3);
    expect(convertQty(1, 'lb', 'g')).toBeCloseTo(453.592, 2);
    expect(convertQty(16, 'oz', 'lb')).toBeCloseTo(1, 3);
  });

  it('converts within volume (ml ↔ l ↔ tsp ↔ tbsp ↔ cup)', () => {
    expect(convertQty(1, 'l', 'ml')).toBeCloseTo(1000, 6);
    expect(convertQty(1, 'tsp', 'ml')).toBeCloseTo(TSP_ML, 3);
    expect(convertQty(1, 'tbsp', 'ml')).toBeCloseTo(TBSP_ML, 3);
    expect(convertQty(1, 'cup', 'ml')).toBeCloseTo(CUP_ML, 3);
    expect(convertQty(1, 'floz', 'ml')).toBeCloseTo(FLOZ_ML, 3);
    expect(convertQty(3, 'tsp', 'tbsp')).toBeCloseTo(1, 3);
  });

  it('converts mass ↔ volume ONLY when a density is supplied', () => {
    // water-like density 1.0 → 1 ml weighs 1 g
    expect(convertQty(100, 'g', 'ml', 1.0)).toBeCloseTo(100, 6);
    expect(convertQty(100, 'ml', 'g', 1.0)).toBeCloseTo(100, 6);
    // flour density 0.53 → 1 cup flour in grams
    expect(convertQty(1, 'cup', 'g', 0.53)).toBeCloseTo(CUP_ML * 0.53, 3);
    // and without density, the same cross conversion is null
    expect(convertQty(1, 'cup', 'g')).toBeNull();
  });

  it('returns null for non-convertible / unknown units', () => {
    expect(convertQty(5, 'piece', 'g', 0.5)).toBeNull();
    expect(convertQty(5, 'g', 'piece', 0.5)).toBeNull();
    expect(convertQty(5, 'g', 'bogus')).toBeNull();
    expect(convertQty(5, 'bogus', 'g')).toBeNull();
    expect(convertQty(2, 'piece', 'piece')).toBe(2); // identity still works
  });
});
