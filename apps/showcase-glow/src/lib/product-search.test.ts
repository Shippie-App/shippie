import { describe, expect, it } from 'bun:test';
import { analyseRoutineEntry, productIngredientText, routineActiveKeys, searchProducts } from './product-search.ts';
import type { Product } from '../db/schema.ts';

function product(overrides: Partial<Product>): Product {
  return {
    id: overrides.id ?? 'p1',
    name: overrides.name ?? 'Barrier Serum',
    brand: overrides.brand ?? 'Glow Lab',
    category: overrides.category ?? 'serum',
    ingredients_json: JSON.stringify(overrides.ingredients_json ? JSON.parse(overrides.ingredients_json) : ['aqua', 'glycerin']),
    actives_json: JSON.stringify(overrides.actives_json ? JSON.parse(overrides.actives_json) : []),
    status: 'active',
    ...overrides,
  };
}

describe('searchProducts', () => {
  const shelf = [
    product({
      id: 'ret',
      name: 'Retinol 0.5% in Squalane',
      brand: 'The Ordinary',
      ingredients_json: JSON.stringify(['aqua', 'retinol', 'squalane']),
      actives_json: JSON.stringify(['retinol', 'squalane']),
    }),
    product({
      id: 'cer',
      name: 'Moisturising Cream',
      brand: 'CeraVe',
      category: 'moisturiser',
      ingredients_json: JSON.stringify(['aqua', 'ceramide np', 'glycerin']),
      actives_json: JSON.stringify(['ceramide', 'glycerin']),
    }),
  ];

  it('finds shelf products by name, brand, category, ingredients, and actives', () => {
    expect(searchProducts('ordinary retinol', shelf)[0]?.product.id).toBe('ret');
    expect(searchProducts('ceramide moisturiser', shelf)[0]?.product.id).toBe('cer');
    expect(searchProducts('squalane', shelf)[0]?.product.id).toBe('ret');
  });

  it('returns starter shelf products for an empty query', () => {
    expect(searchProducts('', shelf, 1)).toEqual([{ product: shelf[0]!, score: 0 }]);
  });
});

describe('routine entry parsing', () => {
  it('detects active keys from a pasted label', () => {
    const parsed = analyseRoutineEntry('Night serum', 'Aqua, Glycerin, Retinol, Parfum');
    expect(parsed.actives.map((a) => a.key)).toContain('retinol');
    expect(parsed.flags.map((f) => f.kind)).toContain('fragrance');
  });

  it('detects active keys from the product name when no label exists', () => {
    expect(routineActiveKeys('Vitamin C Serum', '')).toContain('ascorbic-acid');
  });

  it('prefers stored product actives over best-effort name parsing', () => {
    const shelfProduct = product({
      name: 'Retinol Serum',
      actives_json: JSON.stringify(['niacinamide']),
    });
    expect(routineActiveKeys('Retinol Serum', '', shelfProduct)).toEqual(['niacinamide']);
  });

  it('converts stored shelf ingredients back to editable label text', () => {
    const shelfProduct = product({ ingredients_json: JSON.stringify(['aqua', 'ceramide np']) });
    expect(productIngredientText(shelfProduct)).toBe('aqua, ceramide np');
  });
});
