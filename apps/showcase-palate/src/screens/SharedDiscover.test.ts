import { describe, expect, it } from 'bun:test';
import { mergeDiscoverRows } from './SharedDiscover.tsx';
import type { PublishedRecipe } from '../lib/publish.ts';

function row(over: Partial<PublishedRecipe>): PublishedRecipe {
  return {
    id: 'x',
    sourceRecipeId: 'r',
    sourceVersionId: 'v',
    title: 't',
    servings: 2,
    ingredients: [],
    steps: [],
    tags: [],
    constraints: [],
    lineageSummary: { depth: 1, remixCount: 0 },
    authorDisplayName: 'anonymous',
    ratingStats: { sum: 0, count: 0, avg: 0 },
    cookCount: 0,
    importCount: 0,
    notes: [],
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('mergeDiscoverRows', () => {
  it('merges seeds with published rows and sorts via scorePublished', () => {
    const published = [row({ id: 'p', cookCount: 3 })];
    const seeds = [row({ id: 's', cookCount: 9 })];
    const out = mergeDiscoverRows(published, seeds, 'most-cooked');
    expect(out.map((recipe) => recipe.id)).toEqual(['s', 'p']);
  });

  it('transport rows win over a seed with the same id', () => {
    const published = [row({ id: 'dup', cookCount: 100 })];
    const seeds = [row({ id: 'dup', cookCount: 1 })];
    const out = mergeDiscoverRows(published, seeds, 'most-cooked');
    expect(out).toHaveLength(1);
    expect(out[0]!.cookCount).toBe(100);
  });

  it('applies the newest sort', () => {
    const published = [row({ id: 'a', createdAt: 10 })];
    const seeds = [row({ id: 'b', createdAt: 30 }), row({ id: 'c', createdAt: 20 })];
    expect(mergeDiscoverRows(published, seeds, 'newest').map((recipe) => recipe.id)).toEqual(['b', 'c', 'a']);
  });

  it('returns empty when both inputs are empty', () => {
    expect(mergeDiscoverRows([], [], 'newest')).toEqual([]);
  });
});
