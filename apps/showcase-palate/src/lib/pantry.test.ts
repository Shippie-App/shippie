import { describe, test, expect } from 'bun:test';
import { makePantryItem, addToPantry, removeFromPantry, toPantryLines, pantryByCategory } from './pantry.ts';

describe('pantry', () => {
  test('makePantryItem canonicalizes the typed name', () => {
    const it = makePantryItem('all-purpose flour', 500, 'g', 1);
    expect(it.ingredientId).toBe('flour');
    expect(it.category).toBe('dry-goods');
    expect(it.qty).toBe(500);
    expect(it.unit).toBe('g');
    expect(it.name).toBe('all-purpose flour'); // preserves the user's wording
  });

  test('addToPantry sums same ingredient + unit, keeps different units separate', () => {
    let p = addToPantry([], 'flour', 200, 'g', 1);
    p = addToPantry(p, 'plain flour', 300, 'g', 2); // same canonical id + unit → sum
    expect(p).toHaveLength(1);
    expect(p[0]!.qty).toBe(500);

    p = addToPantry(p, 'flour', 1, 'cup', 3); // same id, different unit → separate
    expect(p).toHaveLength(2);
  });

  test('removeFromPantry drops by id', () => {
    const a = makePantryItem('milk', 1, 'l', 1);
    const b = makePantryItem('eggs', 6, 'piece', 1);
    expect(removeFromPantry([a, b], a.id)).toEqual([b]);
  });

  test('toPantryLines projects to the shopping-subtraction shape', () => {
    const p = [makePantryItem('sugar', 1, 'kg', 1)];
    expect(toPantryLines(p)).toEqual([{ ingredientId: 'sugar', qty: 1, unit: 'kg' }]);
  });

  test('pantryByCategory groups by aisle', () => {
    const p = [makePantryItem('milk', 1, 'l', 1), makePantryItem('flour', 1, 'kg', 1)];
    const groups = pantryByCategory(p);
    expect(groups.map((g) => g.category).sort()).toEqual(['dairy-eggs', 'dry-goods']);
  });
});
