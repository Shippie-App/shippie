import { describe, test, expect } from 'bun:test';
import { ratioNumber, yieldFromRatio, ratioStringFromYield, setActiveRecipe } from './recipe.ts';
import type { Recipe } from '../types.ts';

describe('recipe math', () => {
  test('ratioNumber parses "1:16" to 16', () => {
    expect(ratioNumber('1:16')).toBe(16);
  });

  test('yieldFromRatio: 15g @ "1:16" to 240g', () => {
    expect(yieldFromRatio(15, '1:16')).toBe(240);
  });

  test('ratioStringFromYield: 15g to 240g is "1:16"', () => {
    expect(ratioStringFromYield(15, 240)).toBe('1:16');
  });
});
describe('setActiveRecipe', () => {
  test('marks one active, clears the rest for that bag only', () => {
    const recipes = [
      { id: 'r1', bagId: 'b1', isActive: true } as Recipe,
      { id: 'r2', bagId: 'b1', isActive: false } as Recipe,
      { id: 'r3', bagId: 'b2', isActive: true } as Recipe,
    ];
    const next = setActiveRecipe(recipes, 'r2');
    expect(next.find((r) => r.id === 'r1')!.isActive).toBe(false);
    expect(next.find((r) => r.id === 'r2')!.isActive).toBe(true);
    expect(next.find((r) => r.id === 'r3')!.isActive).toBe(true);
  });
});
