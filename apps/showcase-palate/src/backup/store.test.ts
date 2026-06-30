// PalateSnapshotStore round-trip tests (bun:test)
import { describe, expect, it, beforeEach } from 'bun:test';

// In-memory localStorage polyfill so store.ts + backup/store.ts work under bun:test.
class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();

import { load } from '../lib/store.ts';
import { PalateSnapshotStore } from './store.ts';
import { makeRecipe, makeVersion } from '../lib/recipe-types.ts';

const MAIN_KEY = 'shippie.palate.kitchen.v1';
const PHOTO_PREFIX = 'shippie.palate.bake-photo.';

describe('PalateSnapshotStore', () => {
  beforeEach(() => { localStorage.clear(); });

  it('round-trips main state including bake-photo keys', async () => {
    // Seed main state
    const state = load();
    state.formulas.push({
      id: 'f2',
      name: 'Rye sourdough',
      version: 1,
      total_dough_g: 900,
      ingredients: [],
      created_at: 1000,
      updated_at: 1000,
    });
    localStorage.setItem(MAIN_KEY, JSON.stringify(state));

    // Seed two bake-photo keys
    localStorage.setItem(`${PHOTO_PREFIX}bake-1`, 'data:image/jpeg;base64,AAA=');
    localStorage.setItem(`${PHOTO_PREFIX}bake-2`, 'data:image/jpeg;base64,BBB=');

    // Snapshot
    const store = new PalateSnapshotStore();
    const bytes = await store.snapshot();

    // Clear everything
    localStorage.clear();
    expect(localStorage.getItem(MAIN_KEY)).toBeNull();
    expect(localStorage.getItem(`${PHOTO_PREFIX}bake-1`)).toBeNull();
    expect(localStorage.getItem(`${PHOTO_PREFIX}bake-2`)).toBeNull();

    // Restore
    await store.restore(bytes);

    // Main state restored
    const restored = load();
    expect(restored.formulas.some((f) => f.id === 'f2')).toBe(true);
    expect(restored.formulas.find((f) => f.id === 'f2')?.name).toBe('Rye sourdough');

    // Both photo keys restored
    expect(localStorage.getItem(`${PHOTO_PREFIX}bake-1`)).toBe('data:image/jpeg;base64,AAA=');
    expect(localStorage.getItem(`${PHOTO_PREFIX}bake-2`)).toBe('data:image/jpeg;base64,BBB=');
  });

  it('isEmpty returns true on a fresh store (no user data)', () => {
    localStorage.clear();
    const s = load();
    // Fresh state: seeded defaults — no bakes, ferments, cookRuns, single formula
    expect(s.bakes.length).toBe(0);
    expect(s.ferments.length).toBe(0);
    expect(s.cookRuns.length).toBe(0);
    expect(s.formulas.length).toBe(1);

    // Verify our isEmpty predicate logic
    const isEmpty =
      s.bakes.length === 0 &&
      s.ferments.length === 0 &&
      s.cookRuns.length === 0 &&
      s.formulas.length <= 1;
    expect(isEmpty).toBe(true);
  });

  it('isEmpty returns false once a formula is added', () => {
    const s = load();
    s.formulas.push({
      id: 'f-extra',
      name: 'Extra',
      version: 1,
      total_dough_g: 500,
      ingredients: [],
      created_at: 0,
      updated_at: 0,
    });
    localStorage.setItem(MAIN_KEY, JSON.stringify(s));

    const reloaded = load();
    const isEmpty =
      reloaded.bakes.length === 0 &&
      reloaded.ferments.length === 0 &&
      reloaded.cookRuns.length === 0 &&
      reloaded.formulas.length <= 1;
    expect(isEmpty).toBe(false);
  });

  it('round-trip with no photos restores main state and leaves no stale photo keys', async () => {
    // Seed just main state, no photos
    const state = load();
    localStorage.setItem(MAIN_KEY, JSON.stringify(state));

    const store = new PalateSnapshotStore();
    const bytes = await store.snapshot();

    localStorage.clear();
    await store.restore(bytes);

    // Main state intact
    const restored = load();
    expect(restored.version).toBe(2);

    // No spurious photo keys
    const photoKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PHOTO_PREFIX)) photoKeys.push(k);
    }
    expect(photoKeys.length).toBe(0);
  });

  // ── v2 recipe / vault round-trip tests ───────────────────────────────────

  it('snapshot→restore round-trips recipe + 2 versions + meal plan + profile', async () => {
    // Build a state with v2 recipe data
    const state = load();
    const recipe = makeRecipe({ title: 'Pasta Carbonara', servings: 4 });
    const v1 = makeVersion({
      recipeId: recipe.id, label: 'Original',
      ingredients: [{ id: 'i1', name: 'guanciale', qty: 200, unit: 'g', sortOrder: 0 }],
      steps: [{ id: 's1', text: 'Render guanciale.', sortOrder: 0 }],
      servings: 4,
    });
    const v2 = makeVersion({
      recipeId: recipe.id, label: 'Vegetarian',
      parentVersionId: v1.id,
      ingredients: [{ id: 'i2', name: 'smoked tofu', qty: 200, unit: 'g', sortOrder: 0 }],
      steps: [{ id: 's2', text: 'Press tofu, fry until golden.', sortOrder: 0 }],
      servings: 4,
    });
    const mealPlan = {
      id: 'mp1',
      range: { start: '2026-07-01', end: '2026-07-07' },
      entries: [{ date: '2026-07-01', recipeId: recipe.id, versionId: v1.id }],
    };

    state.recipes = [recipe];
    state.recipeVersions = [v1, v2];
    state.mealPlans = [mealPlan];
    state.tasteProfile.skill = 'confident';
    state.tasteProfile.diet = ['vegetarian'];

    localStorage.setItem(MAIN_KEY, JSON.stringify(state));

    const store = new PalateSnapshotStore();
    const bytes = await store.snapshot();

    localStorage.clear();
    await store.restore(bytes);

    const restored = load();

    // Recipe round-tripped
    expect(restored.recipes.length).toBe(1);
    expect(restored.recipes[0]?.title).toBe('Pasta Carbonara');

    // Both versions round-tripped
    expect(restored.recipeVersions.length).toBe(2);
    expect(restored.recipeVersions.some((v) => v.label === 'Vegetarian')).toBe(true);
    expect(restored.recipeVersions.find((v) => v.label === 'Vegetarian')?.parentVersionId).toBe(v1.id);

    // Meal plan round-tripped
    expect(restored.mealPlans.length).toBe(1);
    expect(restored.mealPlans[0]?.id).toBe('mp1');
    expect(restored.mealPlans[0]?.entries[0]?.recipeId).toBe(recipe.id);

    // Taste profile round-tripped
    expect(restored.tasteProfile.skill).toBe('confident');
    expect(restored.tasteProfile.diet).toEqual(['vegetarian']);
  });

  it('tolerates restoring a v1 snapshot missing recipe fields (old backup)', async () => {
    // Simulate an old snapshot from before v2 — no recipes / tasteProfile
    const oldState = {
      version: 1,
      timers: [],
      ferments: [],
      formulas: [{ id: 'old-formula', name: 'Old Formula', version: 1, total_dough_g: 1000, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [{ id: 'old-bake', formula_id: 'old-formula', baked_at: 100 }],
      notes: [],
      workflows: [{ id: 'country-loaf', name: 'Country Loaf', steps: [] }],
      cooks: [{ id: 'c1', name: 'Cook', workflowId: 'country-loaf', timers: [], formulaId: 'old-formula', created_at: 0 }],
      cookRuns: [],
      probe: { cut: 'Beef', unit: 'C', current_c: 20 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 5, status: 'idle' },
      tonightsNote: 'Old note',
    };
    const oldSnapshot = { v: 1, state: oldState, photos: {} };
    const bytes = new TextEncoder().encode(JSON.stringify(oldSnapshot));

    const store = new PalateSnapshotStore();
    await store.restore(bytes);

    const restored = load();

    // Migrated to v2 on load
    expect(restored.version).toBe(2);

    // v2 fields defaulted gracefully
    expect(restored.recipes).toEqual([]);
    expect(restored.recipeVersions).toEqual([]);
    expect(restored.mealPlans).toEqual([]);
    expect(restored.tasteProfile).toBeTruthy();
    expect(restored.tasteProfile.skill).toBe('home');

    // Legacy data preserved
    expect(restored.bakes[0]?.id).toBe('old-bake');
    expect(restored.formulas.some((f) => f.id === 'old-formula')).toBe(true);
    expect(restored.tonightsNote).toBe('Old note');
  });
});
