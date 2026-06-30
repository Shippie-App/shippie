// store migration / seeding tests
import { describe, expect, it, beforeEach } from 'bun:test';

// Minimal in-memory localStorage so load()/save() work under bun:test.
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

import { load, attachNote, COUNTRY_LOAF_WORKFLOW_ID, COUNTRY_LOAF_STEPS } from './store.ts';
import { makeRecipe } from './recipe-types.ts';
import type { CookNote } from './recipe-types.ts';

const KEY = 'shippie.palate.kitchen.v1';

describe('store load() migration', () => {
  beforeEach(() => { localStorage.clear(); });

  it('seeds workflows + activeFormulaId on a fresh state', () => {
    const s = load();
    expect(s.workflows.length).toBe(1);
    expect(s.workflows[0]!.id).toBe(COUNTRY_LOAF_WORKFLOW_ID);
    expect(s.workflows[0]!.steps.length).toBe(COUNTRY_LOAF_STEPS.length);
    expect(s.activeFormulaId).toBe(s.formulas[0]!.id);
    expect(s.cooks[0]?.workflowId).toBe(COUNTRY_LOAF_WORKFLOW_ID);
    expect(s.cooks[0]?.formulaId).toBe(s.formulas[0]!.id);
    expect(s.cooks[0]?.prep?.length).toBeGreaterThan(0);
    expect(s.cookRuns).toEqual([]);
  });

  it('back-fills workflows for old saved state that lacks the field', () => {
    // Simulate a pre-feature blob: valid v1, no workflows / activeFormulaId.
    const old = {
      version: 1,
      timers: [],
      ferments: [],
      formulas: [{ id: 'f1', name: 'Old', version: 1, total_dough_g: 1000, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [],
      notes: [],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
    };
    localStorage.setItem(KEY, JSON.stringify(old));
    const s = load();
    expect(s.workflows.length).toBeGreaterThanOrEqual(1);
    expect(s.activeFormulaId).toBe('f1');
    expect(s.cooks.length).toBe(1);
    expect(s.cooks[0]!.formulaId).toBe('f1');
    expect(s.cooks[0]!.prep?.length).toBeGreaterThan(0);
    expect(s.cookRuns).toEqual([]);
    // existing data preserved
    expect(s.formulas[0]!.name).toBe('Old');
  });

  it('heals a dangling glance.workflowId', () => {
    const old = {
      version: 1, timers: [], ferments: [],
      formulas: [{ id: 'f1', name: 'Old', version: 1, total_dough_g: 1000, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [], notes: [],
      workflows: [{ id: 'w-real', name: 'Real', steps: [{ word: 'a', mode: 'rest', line: '', time: '' }] }],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 3, workflowId: 'w-missing' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
    };
    localStorage.setItem(KEY, JSON.stringify(old));
    const s = load();
    expect(s.glance.workflowId).toBe('w-real');
    expect(s.glance.stepIndex).toBe(0);
  });

  it('clears a dangling activeCookId', () => {
    const old = {
      version: 1, timers: [], ferments: [],
      formulas: [{ id: 'f1', name: 'Old', version: 1, total_dough_g: 1000, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [], notes: [],
      workflows: [{ id: 'w-real', name: 'Real', steps: [{ word: 'a', mode: 'rest', line: '', time: '' }] }],
      cooks: [{ id: 'cook-real', name: 'Real cook', workflowId: 'w-real', timers: [], formulaId: 'f1', created_at: 0 }],
      activeCookId: 'missing',
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'w-real' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
    };
    localStorage.setItem(KEY, JSON.stringify(old));
    const s = load();
    expect(s.activeCookId).toBeUndefined();
  });

  // ── v1 → v2 migration tests ──────────────────────────────────────────────

  it('migrates v1 blob to v2 with empty recipe arrays and preserved legacy data', () => {
    const v1Blob = {
      version: 1,
      timers: [],
      ferments: [{ id: 'ferm-1', name: 'Bulk', type: 'bulk', status: 'active', started_at: 0, target_duration_s: 3600, updated_at: 0 }],
      formulas: [{ id: 'my-formula', name: 'My Formula', version: 1, total_dough_g: 900, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [{ id: 'bake-1', formula_id: 'my-formula', baked_at: 123 }],
      notes: [],
      workflows: [{ id: 'country-loaf', name: 'Country Loaf', steps: [] }],
      cooks: [{ id: 'c1', name: 'Cook', workflowId: 'country-loaf', timers: [], formulaId: 'my-formula', created_at: 0 }],
      cookRuns: [],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: 'My kitchen note',
    };
    localStorage.setItem(KEY, JSON.stringify(v1Blob));

    const s = load();

    // Migrated to v2
    expect(s.version).toBe(2);

    // New v2 fields initialized to empty defaults
    expect(s.recipes).toEqual([]);
    expect(s.recipeVersions).toEqual([]);
    expect(s.cookNotes).toEqual([]);
    expect(s.mealPlans).toEqual([]);
    expect(s.tasteProfile).toBeTruthy();
    expect(s.tasteProfile.skill).toBe('home');
    expect(s.tasteProfile.diet).toEqual([]);
    expect(s.tasteProfile.defaultServings).toBe(4);
    expect(s.tasteProfile.allergies).toEqual([]);

    // Legacy fields preserved unchanged
    expect(s.ferments[0]?.id).toBe('ferm-1');
    expect(s.bakes[0]?.id).toBe('bake-1');
    expect(s.formulas.some((f) => f.id === 'my-formula')).toBe(true);
    expect(s.tonightsNote).toBe('My kitchen note');
  });

  it('save→load round-trip returns v2 blob (not defaultState)', () => {
    // Build a v2 state by loading fresh state then mutating it
    const state = load();
    expect(state.version).toBe(2); // confirm fresh state is already v2

    // Add a recipe and a distinctive note
    const recipe = makeRecipe({ title: 'Round-trip Pasta' });
    state.recipes = [recipe];
    state.tonightsNote = 'Persisted note for round-trip';

    // Persist to localStorage (simulating what save() writes after its debounce)
    localStorage.setItem(KEY, JSON.stringify(state));

    // Load back — the critical guard: without the fix this returns defaultState() for v2 blobs
    const loaded = load();

    expect(loaded.version).toBe(2);
    expect(loaded.recipes.length).toBe(1);
    expect(loaded.recipes[0]?.title).toBe('Round-trip Pasta');
    expect(loaded.tonightsNote).toBe('Persisted note for round-trip');
    // v2 typed fields present
    expect(loaded.tasteProfile).toBeTruthy();
    expect(loaded.recipeVersions).toEqual([]);
  });

  it('fresh state seeds v2', () => {
    localStorage.clear();
    const s = load();
    expect(s.version).toBe(2);
    expect(s.recipes).toEqual([]);
    expect(s.recipeVersions).toEqual([]);
    expect(s.cookNotes).toEqual([]);
    expect(s.mealPlans).toEqual([]);
    expect(s.tasteProfile).toBeTruthy();
    expect(s.tasteProfile.defaultServings).toBe(4);
  });

  it('heals null v2 fields in a persisted v2 blob', () => {
    const v2Blob = {
      version: 2,
      timers: [],
      ferments: [],
      formulas: [{ id: 'f1', name: 'F', version: 1, total_dough_g: 1000, ingredients: [], created_at: 0, updated_at: 0 }],
      bakes: [],
      notes: [],
      workflows: [{ id: 'country-loaf', name: 'Country Loaf', steps: [] }],
      cooks: [],
      cookRuns: [],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
      recipes: null,
      recipeVersions: null,
      cookNotes: null,
      mealPlans: null,
      tasteProfile: null,
    };
    localStorage.setItem(KEY, JSON.stringify(v2Blob));
    const s = load();
    expect(s.recipes).toEqual([]);
    expect(s.tasteProfile).toBeTruthy();
    expect(s.tasteProfile.defaultServings).toBe(4);
    expect(s.tasteProfile.diet).toEqual([]);
  });

  it('returns clean defaultState for an unknown future version (no data bleed)', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 3, recipes: [{ id: 'x' }] }));
    const s = load();
    expect(s.version).toBe(2);
    expect(s.recipes).toEqual([]);
  });
});

// ── attachNote ────────────────────────────────────────────────────────────────

describe('attachNote', () => {
  it('appends a cook note to state.cookNotes immutably', () => {
    const state = load();
    const note: CookNote = { id: 'n1', recipeId: 'r1', body: 'Great result!', createdAt: 1000 };
    const next = attachNote(state, note);

    // New state has the note
    expect(next.cookNotes).toHaveLength(1);
    expect(next.cookNotes[0]!.id).toBe('n1');
    expect(next.cookNotes[0]!.body).toBe('Great result!');

    // Original state is unchanged (immutability)
    expect(state.cookNotes).toHaveLength(0);
  });

  it('accumulates multiple notes', () => {
    const state = load();
    const n1: CookNote = { id: 'n1', recipeId: 'r1', body: 'First note', createdAt: 1000 };
    const n2: CookNote = { id: 'n2', recipeId: 'r1', body: 'Second note', createdAt: 2000, rating: 4 };
    const s1 = attachNote(state, n1);
    const s2 = attachNote(s1, n2);

    expect(s2.cookNotes).toHaveLength(2);
    expect(s2.cookNotes[1]!.rating).toBe(4);
  });

  it('preserves all existing state fields', () => {
    const state = load();
    const note: CookNote = { id: 'n1', recipeId: 'r1', body: 'Test', createdAt: 0 };
    const next = attachNote(state, note);

    // Core fields unchanged
    expect(next.version).toBe(state.version);
    expect(next.recipes).toBe(state.recipes);
    expect(next.timers).toBe(state.timers);
    expect(next.formulas).toBe(state.formulas);
  });

  it('note with optional versionId and rating round-trips correctly', () => {
    const state = load();
    const note: CookNote = {
      id: 'n1',
      recipeId: 'r1',
      versionId: 'v2',
      body: 'Added extra garlic — much better',
      rating: 5,
      createdAt: 9999,
    };
    const next = attachNote(state, note);
    expect(next.cookNotes[0]!.versionId).toBe('v2');
    expect(next.cookNotes[0]!.rating).toBe(5);
  });
});
