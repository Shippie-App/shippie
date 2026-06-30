// palate. — diffRecipe tests (TDD)
import { describe, test, expect } from 'bun:test';
import { diffRecipe } from './diff.ts';
import type { Ingredient, Step } from './recipe-types.ts';
import { newId } from './id.ts';

function ing(name: string, qty?: number, unit?: string, sortOrder = 0): Ingredient {
  return { id: newId(), name, qty, unit, sortOrder };
}

function step(text: string, sortOrder = 0): Step {
  return { id: newId(), text, sortOrder };
}

describe('diffRecipe — ingredients', () => {
  test('added ingredient appears in ingredientsAdded', () => {
    const base = { ingredients: [ing('flour', 200, 'g')], steps: [] };
    const next = { ingredients: [ing('flour', 200, 'g'), ing('sugar', 50, 'g')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsAdded).toContain('sugar');
    expect(diff.ingredientsRemoved).toHaveLength(0);
    expect(diff.ingredientsChanged).toHaveLength(0);
  });

  test('removed ingredient appears in ingredientsRemoved', () => {
    const base = { ingredients: [ing('flour', 200, 'g'), ing('butter', 100, 'g')], steps: [] };
    const next = { ingredients: [ing('flour', 200, 'g')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsRemoved).toContain('butter');
    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsChanged).toHaveLength(0);
  });

  test('changed qty produces ingredientsChanged with from/to strings', () => {
    const base = { ingredients: [ing('flour', 200, 'g')], steps: [] };
    const next = { ingredients: [ing('flour', 100, 'g')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsChanged).toHaveLength(1);
    const change = diff.ingredientsChanged[0]!;
    expect(change.name).toBe('flour');
    expect(change.from).toBe('200 g');
    expect(change.to).toBe('100 g');
    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsRemoved).toHaveLength(0);
  });

  test('changed unit produces ingredientsChanged', () => {
    const base = { ingredients: [ing('milk', 250, 'ml')], steps: [] };
    const next = { ingredients: [ing('milk', 1, 'cup')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsChanged).toHaveLength(1);
    const milkChange = diff.ingredientsChanged[0]!;
    expect(milkChange.name).toBe('milk');
    expect(milkChange.from).toBe('250 ml');
    expect(milkChange.to).toBe('1 cup');
  });

  test('name matching is normalized (trim + lowercase)', () => {
    const base = { ingredients: [ing('  Butter  ', 100, 'g')], steps: [] };
    const next = { ingredients: [ing('butter', 50, 'g')], steps: [] };

    const diff = diffRecipe(base, next);

    // Should be recognized as the same ingredient (changed), not added+removed
    expect(diff.ingredientsChanged).toHaveLength(1);
    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsRemoved).toHaveLength(0);
  });

  test('same ingredient, same qty+unit — no change reported', () => {
    const base = { ingredients: [ing('salt', 5, 'g')], steps: [] };
    const next = { ingredients: [ing('salt', 5, 'g')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsRemoved).toHaveLength(0);
    expect(diff.ingredientsChanged).toHaveLength(0);
  });

  test('ingredient without qty/unit — name change still detected', () => {
    const base = { ingredients: [ing('olive oil')], steps: [] };
    const next = { ingredients: [ing('coconut oil')], steps: [] };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsRemoved).toContain('olive oil');
    expect(diff.ingredientsAdded).toContain('coconut oil');
  });

  test('duplicate normalized names in same list — last entry wins (Map semantics)', () => {
    // Both "Flour" and "flour" normalize to "flour"; the second insertion
    // overwrites the first in the Map. This is intentional last-wins behaviour:
    // callers are responsible for deduplication before diffing.
    const base = {
      ingredients: [ing('Flour', 100, 'g'), ing('flour', 200, 'g')],
      steps: [],
    };
    const next = {
      ingredients: [ing('flour', 200, 'g')],
      steps: [],
    };

    const diff = diffRecipe(base, next);

    // The base Map ends up with one entry for "flour" (200 g, from the second entry).
    // next also has "flour" at 200 g — so no change is recorded.
    // The first entry (100 g) is silently shadowed; this is the documented behaviour.
    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsRemoved).toHaveLength(0);
    expect(diff.ingredientsChanged).toHaveLength(0);
  });
});

describe('diffRecipe — steps', () => {
  test('changed step text produces stepsChanged with index and from/to', () => {
    const base = { ingredients: [], steps: [step('Mix flour and water'), step('Bake at 180°C')] };
    const next = { ingredients: [], steps: [step('Mix flour and water'), step('Bake at 200°C')] };

    const diff = diffRecipe(base, next);

    expect(diff.stepsChanged).toHaveLength(1);
    const sc0 = diff.stepsChanged[0]!;
    expect(sc0.index).toBe(1);
    expect(sc0.from).toBe('Bake at 180°C');
    expect(sc0.to).toBe('Bake at 200°C');
  });

  test('unchanged steps produce no stepsChanged', () => {
    const base = { ingredients: [], steps: [step('Knead dough for 10 minutes')] };
    const next = { ingredients: [], steps: [step('Knead dough for 10 minutes')] };

    const diff = diffRecipe(base, next);

    expect(diff.stepsChanged).toHaveLength(0);
  });

  test('extra step added at end — only index change beyond original length', () => {
    const base = { ingredients: [], steps: [step('Mix')] };
    const next = { ingredients: [], steps: [step('Mix'), step('Rest for 1 hour')] };

    const diff = diffRecipe(base, next);

    // step at index 0 unchanged; index 1 is new (from '' or undefined)
    expect(diff.stepsChanged).toHaveLength(1);
    const sc1 = diff.stepsChanged[0]!;
    expect(sc1.index).toBe(1);
    expect(sc1.from).toBe('');
    expect(sc1.to).toBe('Rest for 1 hour');
  });

  test('step removed from end', () => {
    const base = { ingredients: [], steps: [step('Mix'), step('Chill for 1 hour')] };
    const next = { ingredients: [], steps: [step('Mix')] };

    const diff = diffRecipe(base, next);

    expect(diff.stepsChanged).toHaveLength(1);
    const sc2 = diff.stepsChanged[0]!;
    expect(sc2.index).toBe(1);
    expect(sc2.from).toBe('Chill for 1 hour');
    expect(sc2.to).toBe('');
  });
});

describe('diffRecipe — combined', () => {
  test('ingredient change + step change both captured', () => {
    const base = {
      ingredients: [ing('flour', 200, 'g'), ing('butter', 50, 'g')],
      steps: [step('Combine'), step('Bake at 180°C')],
    };
    const next = {
      ingredients: [ing('flour', 100, 'g'), ing('olive oil', 30, 'ml')],
      steps: [step('Combine'), step('Bake at 200°C')],
    };

    const diff = diffRecipe(base, next);

    expect(diff.ingredientsRemoved).toContain('butter');
    expect(diff.ingredientsAdded).toContain('olive oil');
    expect(diff.ingredientsChanged).toHaveLength(1);
    expect(diff.ingredientsChanged[0]!.name).toBe('flour');
    expect(diff.stepsChanged).toHaveLength(1);
    expect(diff.stepsChanged[0]!.index).toBe(1);
  });
});
