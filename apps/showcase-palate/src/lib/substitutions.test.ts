// palate. — substitutions + applyConstraints tests
import { describe, expect, it } from 'bun:test';
import { SUB_RULES, substitute, recomputeMacros, looksLikeProse } from './substitutions.ts';
import { applyConstraints } from './remix-engine.ts';
import { makeRecipe } from './recipe-types.ts';
import type { Ingredient, Constraint } from './recipe-types.ts';

// ─── SUB_RULES coverage ──────────────────────────────────────────────────────

describe('SUB_RULES', () => {
  it('has at least one dairy-free rule targeting butter', () => {
    const butterRule = SUB_RULES.find(
      (r) => r.match.test('butter') && r.dietTags.some((t) => t === 'dairy-free'),
    );
    expect(butterRule).toBeDefined();
  });

  it('has at least one gluten-free rule targeting wheat flour', () => {
    const flourRule = SUB_RULES.find(
      (r) =>
        r.match.test('wheat flour') && r.dietTags.some((t) => t === 'gluten-free'),
    );
    expect(flourRule).toBeDefined();
  });
});

// ─── substitute ──────────────────────────────────────────────────────────────

describe('substitute', () => {
  const dairyFreeConstraint: Constraint = { kind: 'diet', value: 'dairy-free' };
  const glutenFreeConstraint: Constraint = { kind: 'diet', value: 'gluten-free' };

  it('swaps butter → olive oil for dairy-free', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 100, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('olive oil');
    expect(changes).toHaveLength(1);
    const ch0 = changes[0]!;
    expect(ch0.from).toBe('butter');
    expect(ch0.to).toBe('olive oil');
  });

  it('includes a note on the dairy-free butter swap', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 50, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.note).toBeTruthy();
    expect(changes[0]!.note).toBeTruthy();
  });

  it('swaps wheat flour → gluten-free flour blend for gluten-free', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'wheat flour', qty: 200, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [glutenFreeConstraint]);
    expect(ingredients[0]!.name).not.toBe('wheat flour');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.from).toBe('wheat flour');
  });

  it('handles plain flour / all-purpose flour for gluten-free', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'plain flour', qty: 150, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients } = substitute(ings, [glutenFreeConstraint]);
    expect(ingredients[0]!.name).not.toBe('plain flour');
  });

  it('leaves unchanged ingredients untouched', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 100, unit: 'g', sortOrder: 0 },
      { id: 'i2', name: 'sugar',  qty: 50,  unit: 'g', sortOrder: 1 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    const sugar = ingredients.find((i) => i.id === 'i2');
    expect(sugar?.name).toBe('sugar');
    expect(changes).toHaveLength(1);
  });

  it('no constraints → no changes', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 100, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, []);
    expect(ingredients[0]!.name).toBe('butter');
    expect(changes).toHaveLength(0);
  });

  it('preserves qty and unit through substitution', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 80, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients } = substitute(ings, [dairyFreeConstraint]);
    const i0 = ingredients[0]!;
    expect(i0.qty).toBe(80);
    expect(i0.unit).toBe('g');
  });

  it('allergy constraint also triggers substitution', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 100, unit: 'g', sortOrder: 0 },
    ];
    const allergyConstraint: Constraint = { kind: 'allergy', value: 'dairy' };
    const { ingredients } = substitute(ings, [allergyConstraint]);
    expect(ingredients[0]!.name).toBe('olive oil');
  });

  it('peanut butter under nut-free is swapped to sunflower seed butter (specific rule fires)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'peanut butter', qty: 2, unit: 'tbsp', sortOrder: 0 },
    ];
    const nutFreeConstraint: Constraint = { kind: 'diet', value: 'nut-free' };
    const { ingredients, changes } = substitute(ings, [nutFreeConstraint]);
    expect(ingredients[0]!.name).toBe('sunflower seed butter');
    expect(changes).toHaveLength(1);
  });

  // ── Dairy butter/milk truth-table ────────────────────────────────────────

  it('peanut butter + dairy-free → UNCHANGED (nut-compound not a dairy product)', () => {
    // The dairy butter rule excludes compound nut/seed names via negative
    // lookbehind, so "peanut butter" is not touched by dairy-free.
    const ings: Ingredient[] = [
      { id: 'i1', name: 'peanut butter', qty: 2, unit: 'tbsp', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('peanut butter');
    expect(changes).toHaveLength(0);
  });

  it('unsalted butter + dairy-free → swapped to olive oil (qualifier word allowed)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'unsalted butter', qty: 100, unit: 'g', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('olive oil');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.from).toBe('unsalted butter');
  });

  it('oat milk + dairy-free → UNCHANGED (plant compound excluded by lookbehind)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'oat milk', qty: 200, unit: 'ml', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('oat milk');
    expect(changes).toHaveLength(0);
  });

  it('coconut milk + dairy-free → UNCHANGED (plant compound excluded by lookbehind)', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'coconut milk', qty: 400, unit: 'ml', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('coconut milk');
    expect(changes).toHaveLength(0);
  });

  it('whole milk + dairy-free → swapped to oat milk', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'whole milk', qty: 250, unit: 'ml', sortOrder: 0 },
    ];
    const { ingredients, changes } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.name).toBe('oat milk');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.from).toBe('whole milk');
    expect(changes[0]!.to).toBe('oat milk');
  });

  it('preserves an existing ingredient note when substituting', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'butter', qty: 100, unit: 'g', note: 'unsalted', sortOrder: 0 },
    ];
    const { ingredients } = substitute(ings, [dairyFreeConstraint]);
    expect(ingredients[0]!.note).toContain('unsalted');
    expect(ingredients[0]!.note).toContain('olive oil');
  });
});

// ─── recomputeMacros ─────────────────────────────────────────────────────────

describe('recomputeMacros', () => {
  it('returns an object (possibly empty) for any ingredient list', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'olive oil', qty: 100, unit: 'ml', sortOrder: 0 },
    ];
    const macros = recomputeMacros(ings);
    expect(typeof macros).toBe('object');
  });

  it('returns kcal for known high-calorie ingredient', () => {
    const ings: Ingredient[] = [
      { id: 'i1', name: 'olive oil', qty: 100, unit: 'g', sortOrder: 0 },
    ];
    const macros = recomputeMacros(ings);
    // olive oil is exactly 884 kcal per 100g per MACRO_TABLE
    expect(macros.kcal).toBe(884);
  });

  it('empty ingredient list returns empty macros', () => {
    const macros = recomputeMacros([]);
    expect(macros.kcal).toBeUndefined();
    expect(macros.protein).toBeUndefined();
  });
});

// ─── applyConstraints ────────────────────────────────────────────────────────

describe('applyConstraints', () => {
  const baseIngredients: Ingredient[] = [
    { id: 'i1', name: 'butter',       qty: 100, unit: 'g',     sortOrder: 0 },
    { id: 'i2', name: 'wheat flour',  qty: 200, unit: 'g',     sortOrder: 1 },
    { id: 'i3', name: 'sugar',        qty: 50,  unit: 'g',     sortOrder: 2 },
    { id: 'i4', name: 'eggs',         qty: 2,   unit: 'piece', sortOrder: 3 },
  ];

  const recipe = makeRecipe({
    title: 'Butter Cake',
    servings: 4,
    ingredients: baseIngredients,
    steps: [{ id: 's1', text: 'Mix ingredients.', sortOrder: 0 }],
  });

  it('scales servings when a servings constraint is present', () => {
    const constraints: Constraint[] = [{ kind: 'servings', value: 2 }];
    const result = applyConstraints(recipe, constraints);
    expect(result.servings).toBe(2);
    const butter = result.ingredients.find((i) => i.name === 'butter');
    expect(butter?.qty).toBeCloseTo(50, 1);
  });

  it('dairy-free constraint swaps butter → olive oil', () => {
    const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];
    const result = applyConstraints(recipe, constraints);
    const oil = result.ingredients.find((i) => i.name === 'olive oil');
    expect(oil).toBeDefined();
    const butter = result.ingredients.find((i) => i.name === 'butter');
    expect(butter).toBeUndefined();
  });

  it('gluten-free constraint swaps wheat flour', () => {
    const constraints: Constraint[] = [{ kind: 'diet', value: 'gluten-free' }];
    const result = applyConstraints(recipe, constraints);
    const flour = result.ingredients.find((i) => i.name === 'wheat flour');
    expect(flour).toBeUndefined();
  });

  it('rationale mentions dairy-free change', () => {
    const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];
    const result = applyConstraints(recipe, constraints);
    expect(result.rationale.toLowerCase()).toContain('butter');
  });

  it('rationale mentions servings change', () => {
    const constraints: Constraint[] = [{ kind: 'servings', value: 2 }];
    const result = applyConstraints(recipe, constraints);
    expect(result.rationale).toContain('2');
  });

  it('rationale mentions each change when multiple constraints applied', () => {
    const constraints: Constraint[] = [
      { kind: 'servings', value: 2 },
      { kind: 'diet',     value: 'dairy-free' },
      { kind: 'diet',     value: 'gluten-free' },
    ];
    const result = applyConstraints(recipe, constraints);
    // Should mention both the sub changes and servings
    expect(result.rationale.toLowerCase()).toContain('butter');
    expect(result.rationale).toContain('2');
  });

  it('no constraints → no substitutions, original servings, rationale is "No changes"', () => {
    const result = applyConstraints(recipe, []);
    expect(result.servings).toBe(4);
    expect(result.rationale.toLowerCase()).toContain('no change');
  });

  it('preserves steps (steps are not modified by deterministic engine)', () => {
    const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];
    const result = applyConstraints(recipe, constraints);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]!.text).toBe('Mix ingredients.');
  });
});

describe('looksLikeProse guard — never swap inside a sentence', () => {
  it('flags a step sentence, not a real ingredient name', () => {
    expect(looksLikeProse('Beat together egg yolks, milk, butter and vanilla')).toBe(true);
    expect(looksLikeProse('unsalted butter')).toBe(false);
    expect(looksLikeProse('gluten-free flour blend')).toBe(false);
  });

  it('substitute leaves a prose "ingredient" untouched (no garbled swap)', () => {
    const prose = '. Beat together egg yolks, milk, butter and vanilla';
    const { ingredients, changes } = substitute(
      [{ id: 'x', name: prose, sortOrder: 0 }],
      [{ kind: 'diet', value: 'dairy-free' }],
    );
    expect(ingredients[0]!.name).toBe(prose);
    expect(changes.length).toBe(0);
  });
});
