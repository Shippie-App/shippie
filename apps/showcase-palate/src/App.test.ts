// Task 6.1 gate tests — probe delisted, ferment data preserved
import { describe, expect, it, beforeEach } from 'bun:test';

// Minimal in-memory localStorage for store tests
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

import { NAV_SCREENS } from './App.tsx';
import { load } from './lib/store.ts';

const KEY = 'shippie.palate.kitchen.v1';

describe('Task 6.1 — probe delisted', () => {
  it('probe is not in NAV_SCREENS', () => {
    expect(NAV_SCREENS).not.toContain('probe');
  });

  it('NAV_SCREENS contains the expected recipe-remix screens', () => {
    expect(NAV_SCREENS).toEqual(['discover', 'shelf', 'capture', 'plan']);
    expect(NAV_SCREENS).not.toContain('rail');
    expect(NAV_SCREENS).not.toContain('dial');
    expect(NAV_SCREENS).not.toContain('glance');
    expect(NAV_SCREENS).not.toContain('scale');
    expect(NAV_SCREENS).not.toContain('more');
  });
});

describe('Task 6.1 — legacy ferment data preserved in state after load()', () => {
  beforeEach(() => { localStorage.clear(); });

  it('ferments from a v1 blob are present after migration', () => {
    const v1Blob = {
      version: 1,
      timers: [],
      ferments: [
        { id: 'ferm-legacy-1', name: 'Sourdough Bulk', type: 'bulk', status: 'active', started_at: 1000000, target_duration_s: 14400, updated_at: 1000001 },
      ],
      formulas: [],
      bakes: [],
      notes: [],
      workflows: [{ id: 'country-loaf', name: 'Country Loaf', steps: [] }],
      cooks: [],
      cookRuns: [],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
    };
    localStorage.setItem(KEY, JSON.stringify(v1Blob));

    const state = load();

    // Migrated to v2
    expect(state.version).toBe(2);
    // Legacy ferment is still in state
    expect(state.ferments.length).toBe(1);
    expect(state.ferments[0]!.id).toBe('ferm-legacy-1');
    expect(state.ferments[0]!.name).toBe('Sourdough Bulk');
    // New recipe arrays initialized empty
    expect(state.recipes).toEqual([]);
    expect(state.recipeVersions).toEqual([]);
  });

  it('ferments from a v2 blob are present after load (no re-migration)', () => {
    const v2Blob = {
      version: 2,
      timers: [],
      ferments: [
        { id: 'ferm-v2', name: 'Rye Starter', type: 'starter', status: 'active', started_at: 2000000, target_duration_s: 86400, updated_at: 2000001 },
      ],
      formulas: [],
      bakes: [],
      notes: [],
      recipes: [],
      recipeVersions: [],
      cookNotes: [],
      mealPlans: [],
      tasteProfile: { diet: [], allergies: [], dislikes: [], cuisinesLoved: [], equipment: [], skill: 'home', defaultServings: 4 },
      workflows: [{ id: 'country-loaf', name: 'Country Loaf', steps: [] }],
      cooks: [],
      cookRuns: [],
      probe: { cut: 'Beef, med-rare', unit: 'C', current_c: 44 },
      glance: { stepIndex: 0, workflowId: 'country-loaf' },
      dial: { minutes: 7.5, status: 'idle' },
      tonightsNote: '',
    };
    localStorage.setItem(KEY, JSON.stringify(v2Blob));

    const state = load();

    expect(state.version).toBe(2);
    expect(state.ferments.length).toBe(1);
    expect(state.ferments[0]!.id).toBe('ferm-v2');
    expect(state.ferments[0]!.name).toBe('Rye Starter');
  });
});
