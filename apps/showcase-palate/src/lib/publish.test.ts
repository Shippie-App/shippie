import { describe, test, expect } from 'bun:test';
import {
  sanitizeRecipeForPublish,
  buildPublishedFromVersion,
  importPublishedAsLocal,
  scorePublished,
  safeConstraints,
  SAFE_CONSTRAINT_KINDS,
  type PublishedRecipe,
} from './publish.ts';
import { makeRecipe, makeVersion } from './recipe-types.ts';
import type { Constraint } from './recipe-types.ts';
import type { PalateState } from './types.ts';

function recipeFixture() {
  const recipe = makeRecipe({
    title: 'Country Loaf',
    servings: 4,
    source: 'https://secret-blog.example/my-private-recipe', // PRIVATE — must never publish
    ingredients: [{ id: 'i1', name: 'flour', qty: 500, unit: 'g', sortOrder: 0 }],
    steps: [{ id: 's1', text: 'mix', sortOrder: 0 }],
    tags: ['bread'],
  });
  const version = makeVersion({
    id: 'v1',
    recipeId: recipe.id,
    label: 'Higher protein',
    rationale: 'User asked: I am diabetic, boost protein and keep it cheap', // PRIVATE prompt echo
    constraints: [
      { kind: 'diet', value: 'high-protein' },          // safe
      { kind: 'allergy', value: 'peanuts' },            // PRIVATE medical
      { kind: 'budget', value: 'thrifty' },             // PRIVATE financial
      { kind: 'macros', value: '40g protein' },         // PRIVATE health
      { kind: 'taste', value: 'no cilantro' },          // PRIVATE personal
      { kind: 'cuisine', value: 'italian' },            // safe
    ] as Constraint[],
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    servings: 4,
  });
  return { recipe, version };
}

const PUBLISHED_KEYS = [
  'id', 'sourceRecipeId', 'sourceVersionId', 'title', 'servings', 'ingredients', 'steps',
  'tags', 'constraints', 'lineageSummary', 'authorDisplayName', 'ratingStats',
  'cookCount', 'importCount', 'notes', 'createdAt', 'updatedAt',
].sort();

describe('sanitizeRecipeForPublish — privacy', () => {
  test('output key-set is a fixed allowlist (new fields cannot leak by default)', () => {
    const { recipe, version } = recipeFixture();
    const pub = sanitizeRecipeForPublish(recipe, version);
    expect(Object.keys(pub).sort()).toEqual(PUBLISHED_KEYS);
  });

  test('never emits the source URL or the rationale text', () => {
    const { recipe, version } = recipeFixture();
    const json = JSON.stringify(sanitizeRecipeForPublish(recipe, version));
    expect(json).not.toContain('secret-blog.example');
    expect(json).not.toContain('diabetic');
    expect(json).not.toContain('rationale');
  });

  test('drops private constraint kinds (allergy/budget/macros/taste), keeps safe ones', () => {
    const { recipe, version } = recipeFixture();
    const pub = sanitizeRecipeForPublish(recipe, version);
    const kinds = pub.constraints.map((c) => c.kind).sort();
    expect(kinds).toEqual(['cuisine', 'diet']);
    for (const c of pub.constraints) expect(SAFE_CONSTRAINT_KINDS.has(c.kind)).toBe(true);
  });

  test('safeConstraints drops every private kind', () => {
    const all: Constraint[] = [
      { kind: 'allergy', value: 'x' }, { kind: 'budget', value: 'x' },
      { kind: 'macros', value: 'x' }, { kind: 'taste', value: 'x' },
      { kind: 'skill', value: 'x' }, { kind: 'on-hand', value: 'x' },
    ];
    expect(safeConstraints(all)).toEqual([]);
  });

  test('cook notes are excluded by default, opt-in only via includeNoteIds', () => {
    const { recipe, version } = recipeFixture();
    const cookNotes = [
      { id: 'n1', body: 'add more salt', rating: 4 },
      { id: 'n2', body: 'private: burned it, felt awful', rating: 1 },
    ];
    const none = sanitizeRecipeForPublish(recipe, version, { cookNotes });
    expect(none.notes).toEqual([]);

    const some = sanitizeRecipeForPublish(recipe, version, { cookNotes, includeNoteIds: ['n1'] });
    expect(some.notes).toEqual([{ body: 'add more salt', rating: 4 }]);
    expect(JSON.stringify(some)).not.toContain('felt awful');
  });

  test('shares no references with the source recipe/version', () => {
    const { recipe, version } = recipeFixture();
    const pub = sanitizeRecipeForPublish(recipe, version);
    expect(pub.ingredients).not.toBe(version.ingredients);
    expect(pub.ingredients[0]).not.toBe(version.ingredients[0]);
  });
});

describe('buildPublishedFromVersion', () => {
  function stateFixture(): { state: PalateState; recipeId: string; versionId: string } {
    const { recipe, version } = recipeFixture();
    const state = {
      recipes: [recipe],
      recipeVersions: [version],
      cookNotes: [
        { id: 'n1', recipeId: recipe.id, body: 'great', rating: 5, createdAt: 1 },
        { id: 'other', recipeId: 'other-recipe', body: 'not mine', createdAt: 1 },
      ],
      mealPlans: [{ id: 'mp', range: { start: '2026-01-01', end: '2026-01-07' }, entries: [] }],
      tasteProfile: { diet: [], allergies: ['peanuts'], dislikes: [], cuisinesLoved: [], equipment: [], skill: 'home', defaultServings: 2 },
      shoppingChecked: { 'x': true },
    } as unknown as PalateState;
    return { state, recipeId: recipe.id, versionId: version.id };
  }

  test('only the recipe own notes are candidate (not other recipes / meal plans / taste profile)', () => {
    const { state, recipeId, versionId } = stateFixture();
    const pub = buildPublishedFromVersion(state, recipeId, versionId, { includeNoteIds: ['other'] });
    expect(pub.notes).toEqual([]); // 'other' belongs to another recipe → not a candidate
    const json = JSON.stringify(pub);
    expect(json).not.toContain('not mine');
    expect(json).not.toContain('2026-01-01'); // no meal plan
    expect(json).not.toContain('peanuts');    // no taste-profile allergy
  });

  test('lineage summary is counts only (no free text)', () => {
    const { state, recipeId, versionId } = stateFixture();
    const pub = buildPublishedFromVersion(state, recipeId, versionId);
    expect(Object.keys(pub.lineageSummary).sort()).toEqual(['depth', 'remixCount']);
    expect(pub.lineageSummary.depth).toBeGreaterThanOrEqual(1);
  });
});

describe('importPublishedAsLocal', () => {
  function publishedFixture(): PublishedRecipe {
    const { recipe, version } = recipeFixture();
    return sanitizeRecipeForPublish(recipe, version);
  }

  test('creates a new local recipe + root version with fresh ids', () => {
    const pub = publishedFixture();
    const { recipe, rootVersion } = importPublishedAsLocal(pub);
    expect(recipe.id).not.toBe(pub.sourceRecipeId);
    expect(rootVersion.id).toBe(recipe.rootVersionId);
    expect(rootVersion.parentVersionId).toBeUndefined();
    expect(recipe.title).toBe(pub.title);
    expect(recipe.source).toBeUndefined(); // never carries a source URL
  });

  test('two imports of the same published recipe yield distinct local ids', () => {
    const pub = publishedFixture();
    const a = importPublishedAsLocal(pub);
    const b = importPublishedAsLocal(pub);
    expect(a.recipe.id).not.toBe(b.recipe.id);
    expect(a.rootVersion.id).not.toBe(b.rootVersion.id);
    expect(a.recipe.ingredients[0]!.id).not.toBe(b.recipe.ingredients[0]!.id);
  });
});

describe('scorePublished — deterministic + tie-safe', () => {
  function row(over: Partial<PublishedRecipe>): PublishedRecipe {
    return {
      id: 'x', sourceRecipeId: 'r', sourceVersionId: 'v', title: 't', servings: 2,
      ingredients: [], steps: [], tags: [], constraints: [],
      lineageSummary: { depth: 1, remixCount: 0 }, authorDisplayName: 'anonymous',
      ratingStats: { sum: 0, count: 0, avg: 0 }, cookCount: 0, importCount: 0, notes: [],
      createdAt: 0, updatedAt: 0, ...over,
    };
  }

  test('most-cooked orders by cookCount desc', () => {
    const rows = [row({ id: 'a', cookCount: 1 }), row({ id: 'b', cookCount: 9 }), row({ id: 'c', cookCount: 5 })];
    expect(scorePublished(rows, 'most-cooked').map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  test('newest orders by createdAt desc', () => {
    const rows = [row({ id: 'a', createdAt: 10 }), row({ id: 'b', createdAt: 30 }), row({ id: 'c', createdAt: 20 })];
    expect(scorePublished(rows, 'newest').map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  test('ties break deterministically (createdAt desc, then id asc) regardless of input order', () => {
    const a = row({ id: 'a', cookCount: 5, createdAt: 100 });
    const b = row({ id: 'b', cookCount: 5, createdAt: 100 });
    const c = row({ id: 'c', cookCount: 5, createdAt: 200 });
    const one = scorePublished([a, b, c], 'most-cooked').map((r) => r.id);
    const two = scorePublished([c, b, a], 'most-cooked').map((r) => r.id);
    expect(one).toEqual(two);
    expect(one).toEqual(['c', 'a', 'b']); // c newest first; a<b by id
  });

  test('highest-rated: avg desc, more ratings breaks an equal-average tie', () => {
    const rows = [
      row({ id: 'a', ratingStats: { sum: 8, count: 2, avg: 4 } }),
      row({ id: 'b', ratingStats: { sum: 40, count: 10, avg: 4 } }),
      row({ id: 'c', ratingStats: { sum: 5, count: 1, avg: 5 } }),
      row({ id: 'd', ratingStats: { sum: 0, count: 0, avg: 0 } }),
    ];
    expect(scorePublished(rows, 'highest-rated').map((r) => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });

  test('does not mutate the input array', () => {
    const rows = [row({ id: 'a', cookCount: 1 }), row({ id: 'b', cookCount: 2 })];
    const before = rows.map((r) => r.id);
    scorePublished(rows, 'most-cooked');
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});
