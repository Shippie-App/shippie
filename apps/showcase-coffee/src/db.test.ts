import { describe, test, expect } from 'bun:test';
import { bagsByStatus, activeRecipeForBag, brewsForBag, scoresForBag, distinctOrigins, bagsByProcess, load, sampleStore } from './db.ts';
import type { Store } from './db.ts';
import type { Bag, Recipe, BrewLog, CupScore } from './types.ts';

// Minimal fixtures — only the fields the selectors read.
const bag = (id: string, status: Bag['status'], originCountry?: string): Bag =>
  ({ id, status, originCountry } as Bag);
const recipe = (id: string, bagId: string, isActive: boolean): Recipe =>
  ({ id, bagId, isActive } as Recipe);
const brew = (id: string, bagId: string, createdAt: string): BrewLog =>
  ({ id, bagId, createdAt } as BrewLog);
const score = (id: string, bagId: string): CupScore => ({ id, bagId } as CupScore);

function store(partial: Partial<Store>): Store {
  return {
    bags: [], recipes: [], brewLogs: [], cupScores: [], grinders: [], syncQueue: [],
    ...partial,
  };
}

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

describe('load', () => {
  test('starts empty instead of seeding sample history', () => {
    localStorage.clear();
    expect(load()).toEqual(store({}));
  });

  test('keeps sample history behind an explicit action', () => {
    const samples = sampleStore();
    expect(samples.bags.length).toBeGreaterThan(0);
    expect(samples.brewLogs.length).toBeGreaterThan(0);
    expect(samples.cupScores.length).toBeGreaterThan(0);
  });
});

describe('bagsByStatus (cellar tabs)', () => {
  test('filters to the requested status only', () => {
    const s = store({ bags: [bag('a', 'active'), bag('w', 'wishlist'), bag('f', 'finished'), bag('a2', 'active')] });
    expect(bagsByStatus(s, 'active').map((b) => b.id)).toEqual(['a', 'a2']);
    expect(bagsByStatus(s, 'wishlist').map((b) => b.id)).toEqual(['w']);
    expect(bagsByStatus(s, 'finished').map((b) => b.id)).toEqual(['f']);
  });
});

describe('activeRecipeForBag (switching bags / brew)', () => {
  test('prefers the active recipe for that bag', () => {
    const s = store({ recipes: [recipe('r1', 'b1', false), recipe('r2', 'b1', true), recipe('r3', 'b2', true)] });
    expect(activeRecipeForBag(s, 'b1')?.id).toBe('r2');
  });
  test('falls back to any recipe for the bag when none is active', () => {
    const s = store({ recipes: [recipe('r1', 'b1', false)] });
    expect(activeRecipeForBag(s, 'b1')?.id).toBe('r1');
  });
  test('returns undefined when the bag has no recipe', () => {
    const s = store({ recipes: [recipe('r3', 'b2', true)] });
    expect(activeRecipeForBag(s, 'b1')).toBeUndefined();
  });
});

describe('brewsForBag (bag detail history)', () => {
  test('filters to the bag and sorts newest first', () => {
    const s = store({ brewLogs: [
      brew('old', 'b1', '2026-06-01T08:00:00.000Z'),
      brew('other', 'b2', '2026-06-10T08:00:00.000Z'),
      brew('new', 'b1', '2026-06-09T08:00:00.000Z'),
    ] });
    expect(brewsForBag(s, 'b1').map((b) => b.id)).toEqual(['new', 'old']);
  });
});

describe('scoresForBag', () => {
  test('filters cup scores to the bag', () => {
    const s = store({ cupScores: [score('s1', 'b1'), score('s2', 'b2'), score('s3', 'b1')] });
    expect(scoresForBag(s, 'b1').map((c) => c.id)).toEqual(['s1', 's3']);
  });
});

describe('distinctOrigins (cellar stat)', () => {
  test('counts unique non-empty origin countries', () => {
    const s = store({ bags: [
      bag('a', 'active', 'Ethiopia'),
      bag('b', 'active', 'Colombia'),
      bag('c', 'active', 'Ethiopia'),
      bag('d', 'active', undefined),
    ] });
    expect(distinctOrigins(s)).toBe(2);
  });
});

describe('Recipe optional grinder + clicks fields (Task 7)', () => {
  const fullRecipe = (id: string, bagId: string, overrides?: Partial<Recipe>): Recipe => ({
    id,
    bagId,
    method: 'v60',
    dose: 15,
    yield: 240,
    ratio: '1:16',
    grindSetting: 'medium',
    waterTemp: 94,
    totalTime: 180,
    steps: [],
    isActive: true,
    isDialled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  });

  test('recipe with clicks and grinderId is accessible via selector', () => {
    const s = store({
      recipes: [fullRecipe('r1', 'b1', { clicks: 42, grinderId: 'g1', isActive: true })],
    });
    const r = activeRecipeForBag(s, 'b1');
    expect(r?.clicks).toBe(42);
    expect(r?.grinderId).toBe('g1');
  });

  test('recipe without clicks is valid (absence is fine)', () => {
    const s = store({ recipes: [fullRecipe('r1', 'b1', { isActive: true })] });
    const r = activeRecipeForBag(s, 'b1');
    expect(r?.clicks).toBeUndefined();
  });
});

describe('bagsByProcess (Task 9 — process→bean quick-link)', () => {
  test('returns bags whose process matches the slug (case-insensitive)', () => {
    const s = store({
      bags: [
        { ...bag('a', 'active'), process: 'Washed' },
        { ...bag('b', 'active'), process: 'Natural' },
        { ...bag('c', 'finished'), process: 'Washed' },
      ],
    });
    expect(bagsByProcess(s, 'washed').map((b) => b.id)).toEqual(['a', 'c']);
  });

  test('matches hyphenated slugs to space-separated process names', () => {
    const s = store({
      bags: [
        { ...bag('a', 'active'), process: 'Anaerobic Natural' },
        { ...bag('b', 'active'), process: 'Natural' },
      ],
    });
    expect(bagsByProcess(s, 'anaerobic-natural').map((b) => b.id)).toEqual(['a']);
  });

  test('returns empty array when no bags match', () => {
    const s = store({ bags: [{ ...bag('a', 'active'), process: 'Washed' }] });
    expect(bagsByProcess(s, 'honey')).toHaveLength(0);
  });

  test('returns empty array when bags have no process set', () => {
    const s = store({ bags: [bag('a', 'active')] });
    expect(bagsByProcess(s, 'washed')).toHaveLength(0);
  });
});
