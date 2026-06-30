// palate. — remix-engine tests
import { describe, expect, it } from 'bun:test';
import { scaleRecipe, convertUnits, applyConstraints } from './remix-engine.ts';
import { makeRecipe } from './recipe-types.ts';
import type { Ingredient } from './recipe-types.ts';

// ─── scaleRecipe ─────────────────────────────────────────────────────────────

describe('scaleRecipe', () => {
  const baseIngredients: Ingredient[] = [
    { id: 'i1', name: 'flour',   qty: 200, unit: 'g',     sortOrder: 0 },
    { id: 'i2', name: 'eggs',    qty: 2,   unit: 'piece', sortOrder: 1 },
    { id: 'i3', name: 'vanilla',                           sortOrder: 2 }, // no qty
  ];

  const recipe = makeRecipe({
    title: 'Test Cake',
    servings: 4,
    ingredients: baseIngredients,
    steps: [],
  });

  it('halves quantities when scaling 4→2', () => {
    const result = scaleRecipe(recipe, 2);
    expect(result.servings).toBe(2);
    const flour = result.ingredients.find((i) => i.name === 'flour');
    expect(flour?.qty).toBeCloseTo(100, 1);
  });

  it('doubles quantities when scaling 4→8', () => {
    const result = scaleRecipe(recipe, 8);
    const flour = result.ingredients.find((i) => i.name === 'flour');
    expect(flour?.qty).toBeCloseTo(400, 1);
  });

  it('passes through ingredients without qty unchanged', () => {
    const result = scaleRecipe(recipe, 2);
    const vanilla = result.ingredients.find((i) => i.name === 'vanilla');
    expect(vanilla?.qty).toBeUndefined();
  });

  it('preserves id and sortOrder after scaling', () => {
    const result = scaleRecipe(recipe, 2);
    const flour = result.ingredients.find((i) => i.id === 'i1');
    expect(flour?.id).toBe('i1');
    expect(flour?.sortOrder).toBe(0);
  });

  it('scales piece-unit quantities (eggs)', () => {
    const result = scaleRecipe(recipe, 8);
    const eggs = result.ingredients.find((i) => i.name === 'eggs');
    expect(eggs?.qty).toBeCloseTo(4, 1);
    expect(eggs?.unit).toBe('piece');
  });

  it('returns new servings in the result', () => {
    expect(scaleRecipe(recipe, 6).servings).toBe(6);
  });
});

// ─── convertUnits ────────────────────────────────────────────────────────────

describe('convertUnits', () => {
  it('converts g → oz (metric→imperial)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'flour', qty: 200, unit: 'g', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.unit).toBe('oz');
    // 200g / 28.35 ≈ 7.055 oz
    expect(r0.qty).toBeCloseTo(200 / 28.35, 1);
  });

  it('converts kg → lb (metric→imperial)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'beef', qty: 1, unit: 'kg', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.unit).toBe('lb');
    expect(r0.qty).toBeCloseTo(2.205, 2);
  });

  it('converts ml → cup (metric→imperial) — 236.6ml ≈ 1 cup', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'milk', qty: 236.6, unit: 'ml', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.unit).toBe('cup');
    expect(r0.qty).toBeCloseTo(1, 2);
  });

  it('converts l → cup (metric→imperial)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'stock', qty: 1, unit: 'l', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.unit).toBe('cup');
    expect(r0.qty).toBeCloseTo(4.227, 2);
  });

  it('converts oz → g (imperial→metric)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 4, unit: 'oz', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'metric');
    const r0 = result[0]!;
    expect(r0.unit).toBe('g');
    expect(r0.qty).toBeCloseTo(4 * 28.35, 1);
  });

  it('converts lb → g (imperial→metric)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'pork', qty: 1, unit: 'lb', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'metric');
    const r0 = result[0]!;
    expect(r0.unit).toBe('g');
    expect(r0.qty).toBeCloseTo(453.59, 1);
  });

  it('converts cup → ml (imperial→metric)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'cream', qty: 2, unit: 'cup', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'metric');
    const r0 = result[0]!;
    expect(r0.unit).toBe('ml');
    expect(r0.qty).toBeCloseTo(473.2, 1);
  });

  it('leaves piece untouched (non-convertible)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'egg', qty: 2, unit: 'piece', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.unit).toBe('piece');
    expect(r0.qty).toBe(2);
  });

  it('leaves tsp untouched (cross-system small unit)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'salt', qty: 1, unit: 'tsp', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'metric');
    const r0 = result[0]!;
    expect(r0.unit).toBe('tsp');
    expect(r0.qty).toBe(1);
  });

  it('leaves ingredient without qty unchanged', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'vanilla', unit: 'g', sortOrder: 0 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.qty).toBeUndefined();
    expect(r0.unit).toBe('g');
  });

  it('preserves id, name, note, sortOrder through conversion', () => {
    const ings: Ingredient[] = [
      { id: 'x99', name: 'olive oil', qty: 100, unit: 'ml', note: 'extra virgin', sortOrder: 3 },
    ];
    const result = convertUnits(ings, 'imperial');
    const r0 = result[0]!;
    expect(r0.id).toBe('x99');
    expect(r0.name).toBe('olive oil');
    expect(r0.note).toBe('extra virgin');
    expect(r0.sortOrder).toBe(3);
  });
});

// ─── applyConstraints (unit-system + defensive copy) ─────────────────────────

describe('applyConstraints (remix-engine)', () => {
  const gramRecipe = makeRecipe({
    title: 'Unit Test',
    servings: 2,
    ingredients: [
      { id: 'i1', name: 'flour', qty: 100, unit: 'g', sortOrder: 0 },
    ],
    steps: [{ id: 's1', text: 'Mix.', sortOrder: 0 }],
  });

  it('unit-system imperial converts gram ingredient to oz', () => {
    const result = applyConstraints(gramRecipe, [{ kind: 'unit-system', value: 'imperial' }]);
    const flour = result.ingredients.find((i) => i.id === 'i1');
    expect(flour?.unit).toBe('oz');
    expect(flour?.qty).toBeCloseTo(100 / 28.35, 1);
    expect(result.rationale).toContain('imperial');
  });

  it('unit-system rationale says "Converted to imperial."', () => {
    const result = applyConstraints(gramRecipe, [{ kind: 'unit-system', value: 'imperial' }]);
    expect(result.rationale).toContain('Converted to imperial.');
  });

  it('returns a defensive copy of steps (mutating result does not affect source)', () => {
    const result = applyConstraints(gramRecipe, []);
    result.steps[0]!.text = 'MUTATED';
    expect(gramRecipe.steps[0]!.text).toBe('Mix.');
  });
});
