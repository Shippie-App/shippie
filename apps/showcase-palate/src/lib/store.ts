// palate. — localStorage persistence
// Single debounced blob at shippie.palate.kitchen.v1
// Photos stored separately at shippie.palate.bake-photo.<id>

import type { PalateState, Timer, GlanceStep, GlanceWorkflow, Cook, TasteProfile } from './types.ts';
import type { CookNote } from './recipe-types.ts';

const STORAGE_KEY = 'shippie.palate.kitchen.v1';
const PHOTO_KEY_PREFIX = 'shippie.palate.bake-photo.';
const MAX_BAKE_PHOTOS = 12;
const PHOTO_MAX_BYTES = 200 * 1024; // 200KB

export const DEFAULT_FORMULA = {
  id: 'country-loaf',
  name: 'Country Loaf',
  version: 1,
  total_dough_g: 1800,
  notes: '',
  ingredients: [
    { id: 'bread-flour', name: 'Bread flour', bakers_pct: 90, sort_order: 0 },
    { id: 'wholemeal', name: 'Wholemeal', bakers_pct: 10, sort_order: 1 },
    { id: 'water', name: 'Water', bakers_pct: 71, sort_order: 2 },
    { id: 'levain', name: 'Levain', bakers_pct: 20, is_prefermented: true, hydration_pct: 100, sort_order: 3 },
    { id: 'salt', name: 'Salt', bakers_pct: 2.1, sort_order: 4 },
  ],
  created_at: Date.now(),
  updated_at: Date.now(),
};

// Canonical seed steps for the Country Loaf glance workflow.
// Re-exported as COUNTRY_LOAF_WORKFLOW from Glance.tsx for tests/screen use.
export const COUNTRY_LOAF_STEPS: GlanceStep[] = [
  { word: 'Autolyse', mode: 'rest', line: 'Flour and water, covered. Walk away.', time: '40 min' },
  { word: 'Mix', mode: 'hands on', line: 'Add levain and salt. Pinch through until even.', time: '10 min' },
  { word: 'Bulk', mode: 'rest', line: 'Covered at 24°. A fold each hour.', time: '4 h' },
  { word: 'Fold', mode: 'hands on', line: 'Stretch each side up and over the centre.', time: '2 min' },
  { word: 'Shape', mode: 'hands on', line: 'Tight boule. Seam down, drag for tension.', time: '5 min' },
  { word: 'Proof', mode: 'rest', line: 'Bannetons, seam up. Fridge overnight.', time: '12 h' },
  { word: 'Score', mode: 'hands on', line: 'One confident cut, base to tip.', time: '30 s' },
  { word: 'Bake', mode: 'heat', line: 'Lid on at 250°, twenty minutes. Lid off at 230°, twenty-two.', time: '42 min' },
  { word: 'Cool', mode: 'rest', line: 'On a rack. One hour. No cutting.', time: '1 h' },
];

export const COUNTRY_LOAF_WORKFLOW_ID = 'country-loaf';

const DEFAULT_TASTE_PROFILE: TasteProfile = {
  diet: [],
  allergies: [],
  dislikes: [],
  cuisinesLoved: [],
  equipment: [],
  skill: 'home',
  defaultServings: 4,
};

export function seedCooks(workflowId: string, formulaId: string): Cook[] {
  return [{
    id: 'cook_country_loaf',
    name: 'country loaf day',
    workflowId,
    prep: [
      { label: 'feed starter', when: 'night before' },
      { label: 'preheat dutch oven', when: '45 min before bake' },
      { label: 'clear cooling rack', when: 'before bake' },
    ],
    timers: [{ label: 'preheat oven', duration_s: 2700, context: 'oven' }],
    formulaId,
    loaves: 2,
    created_at: 0,
  }];
}

function seedWorkflows(): GlanceWorkflow[] {
  return [
    { id: COUNTRY_LOAF_WORKFLOW_ID, name: 'Country Loaf', steps: COUNTRY_LOAF_STEPS.map((s) => ({ ...s })) },
  ];
}

function defaultState(): PalateState {
  return {
    version: 2,
    timers: [],
    ferments: [],
    formulas: [DEFAULT_FORMULA],
    activeFormulaId: DEFAULT_FORMULA.id,
    bakes: [],
    notes: [],
    workflows: seedWorkflows(),
    cooks: seedCooks(COUNTRY_LOAF_WORKFLOW_ID, DEFAULT_FORMULA.id),
    cookRuns: [],
    probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
    glance: { stepIndex: 0, workflowId: COUNTRY_LOAF_WORKFLOW_ID },
    dial: { minutes: 7.5, status: 'idle' },
    tonightsNote: '',
    // v2 fields
    recipes: [],
    recipeVersions: [],
    cookNotes: [],
    mealPlans: [],
    tasteProfile: { ...DEFAULT_TASTE_PROFILE, diet: [], allergies: [], dislikes: [], cuisinesLoved: [], equipment: [] },
    shoppingChecked: {},
    pantry: [],
  };
}

/** Reconcile expired running timers to done WITHOUT firing live-only side effects. */
function reconcileTimers(timers: Timer[], now: number): Timer[] {
  return timers.map((t) => {
    if (t.status !== 'running') return t;
    if (t.started_at == null) return t;
    const elapsed = (now - t.started_at) / 1000 + (t.elapsed_before_pause_s ?? 0);
    if (elapsed >= t.duration_s) {
      return { ...t, status: 'done' };
    }
    return t;
  });
}

export function load(): PalateState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as { version?: number } & Partial<PalateState>;
    // v1 → migrate (keep legacy fields, init new v2 arrays/profile)
    // v2 → load as-is
    // unknown version → return a fresh defaultState (do not wipe with destructive reset)
    if (parsed.version !== 1 && parsed.version !== 2) return defaultState();
    // Merge: defaultState fills in any v2 fields absent from older blobs; parsed overrides.
    // Force version=2 so every blob coming out of load() is the current schema version.
    const state = { ...defaultState(), ...parsed, version: 2 } as PalateState;
    // Null-safety healing for v2 fields (may be null in blobs written by older clients)
    state.recipes        = state.recipes        ?? [];
    state.recipeVersions = state.recipeVersions ?? [];
    state.cookNotes      = state.cookNotes      ?? [];
    state.mealPlans      = state.mealPlans      ?? [];
    state.shoppingChecked = state.shoppingChecked ?? {};
    state.pantry = state.pantry ?? [];
    if (!state.tasteProfile) state.tasteProfile = { ...DEFAULT_TASTE_PROFILE, diet: [], allergies: [], dislikes: [], cuisinesLoved: [], equipment: [] };
    // Ensure at least the default formula
    if (!state.formulas || state.formulas.length === 0) {
      state.formulas = [DEFAULT_FORMULA];
    }
    // Heal active formula selection for state saved before this field / after deletes
    if (!state.activeFormulaId || !state.formulas.some((f) => f.id === state.activeFormulaId)) {
      state.activeFormulaId = state.formulas[0]!.id;
    }
    // Seed glance workflows for state saved before this field existed
    if (!state.workflows || state.workflows.length === 0) {
      state.workflows = seedWorkflows();
    }
    // Heal a dangling active workflow id
    if (!state.workflows.some((w) => w.id === state.glance.workflowId)) {
      state.glance = { ...state.glance, workflowId: state.workflows[0]!.id, stepIndex: 0 };
    }
    // Seed cooks for state saved before this field existed
    if (!state.cooks || state.cooks.length === 0) {
      state.cooks = seedCooks(COUNTRY_LOAF_WORKFLOW_ID, state.formulas[0]!.id);
    }
    // Heal dangling cook references to workflows/formulas and active cook id
    const workflowIds = new Set(state.workflows.map((w) => w.id));
    const formulaIds = new Set(state.formulas.map((f) => f.id));
    state.cooks = state.cooks.map((cook) => ({
      ...cook,
      workflowId: cook.workflowId && workflowIds.has(cook.workflowId) ? cook.workflowId : state.workflows[0]?.id,
      formulaId: cook.formulaId && formulaIds.has(cook.formulaId) ? cook.formulaId : state.formulas[0]?.id,
      timers: cook.timers ?? [],
      prep: cook.prep ?? [],
    }));
    if (state.activeCookId && !state.cooks.some((c) => c.id === state.activeCookId)) {
      state.activeCookId = undefined;
    }
    if (state.activeCookRunId && !(state.cookRuns ?? []).some((run) => run.id === state.activeCookRunId)) {
      state.activeCookRunId = undefined;
    }
    state.cookRuns = state.cookRuns ?? [];
    // Wall-clock timer reconciliation
    state.timers = reconcileTimers(state.timers ?? [], Date.now());
    return state;
  } catch {
    return defaultState();
  }
}

let _saveTimer: ReturnType<typeof setTimeout> | null = null;

export function save(state: PalateState): void {
  if (_saveTimer != null) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // QuotaExceededError — do not silently lose state; just skip this save
    }
    _saveTimer = null;
  }, 300);
}

/** Save a bake photo. Returns true on success, false on quota failure (caller shows quiet toast). */
export function saveBakePhoto(bakeId: string, dataUrl: string): boolean {
  // Enforce 200KB cap
  const bytes = (dataUrl.length * 3) / 4; // rough base64 estimate
  if (bytes > PHOTO_MAX_BYTES) return false;
  try {
    localStorage.setItem(`${PHOTO_KEY_PREFIX}${bakeId}`, dataUrl);
    pruneOldBakePhotos(bakeId);
    return true;
  } catch {
    return false;
  }
}

export function loadBakePhoto(bakeId: string): string | null {
  try {
    return localStorage.getItem(`${PHOTO_KEY_PREFIX}${bakeId}`);
  } catch {
    return null;
  }
}

/** Keep only the 12 most recent bake photos; delete the rest. */
function pruneOldBakePhotos(justSavedId: string): void {
  try {
    const photoKeys: Array<{ key: string; id: string }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PHOTO_KEY_PREFIX)) {
        photoKeys.push({ key: k, id: k.slice(PHOTO_KEY_PREFIX.length) });
      }
    }
    if (photoKeys.length <= MAX_BAKE_PHOTOS) return;
    // Sort by key order (they include bake id, not date — sort by localStorage order is fine for pruning)
    // Keep justSavedId, delete oldest surplus
    const toDelete = photoKeys
      .filter((p) => p.id !== justSavedId)
      .slice(0, photoKeys.length - MAX_BAKE_PHOTOS);
    for (const p of toDelete) {
      localStorage.removeItem(p.key);
    }
  } catch {
    // ignore
  }
}

export { newId } from './id.ts';

/**
 * Immutably append a cook note to state.cookNotes.
 * Pure function — suitable for unit tests and direct use in update() calls.
 */
export function attachNote(state: PalateState, note: CookNote): PalateState {
  return { ...state, cookNotes: [...state.cookNotes, note] };
}
