import { describe, expect, it } from 'bun:test';
import { buildDiscoverSuggestions } from './Discover.tsx';
import type { Recipe, RecipeVersion } from '../lib/types.ts';

function recipe(id: string, title: string): Recipe {
  return {
    id,
    title,
    servings: 2,
    ingredients: [
      { id: `${id}-beans`, name: 'cannellini beans', sortOrder: 0 },
      { id: `${id}-tomatoes`, name: 'chopped tomatoes', sortOrder: 1 },
    ],
    steps: [],
    tags: [],
    rootVersionId: `${id}-root`,
    createdAt: 1,
    updatedAt: 1,
  };
}

function version(id: string, recipeId: string): RecipeVersion {
  return {
    id,
    recipeId,
    label: 'Original',
    constraints: [],
    rationale: 'Original',
    diff: { ingredientsAdded: [], ingredientsRemoved: [], ingredientsChanged: [], stepsChanged: [] },
    ingredients: [
      { id: `${id}-beans`, name: 'cannellini beans', sortOrder: 0 },
      { id: `${id}-tomatoes`, name: 'chopped tomatoes', sortOrder: 1 },
    ],
    steps: [],
    servings: 2,
    source: 'manual',
    createdAt: 1,
  };
}

describe('buildDiscoverSuggestions', () => {
  it('ranks saved recipes by pantry matches', () => {
    const suggestions = buildDiscoverSuggestions(
      [recipe('r1', 'Beans on Toast')],
      [version('v1', 'r1')],
      'beans, tomatoes',
      null,
      new Set(),
    );

    expect(suggestions[0]!.title).toBe('Beans on Toast');
    expect(suggestions[0]!.matchCount).toBe(2);
  });

  it('removes skipped suggestions', () => {
    const suggestions = buildDiscoverSuggestions([], [], '', null, new Set(['starter:tomato-bean-skillet']));
    expect(suggestions.some((suggestion) => suggestion.id === 'starter:tomato-bean-skillet')).toBe(false);
  });
});
