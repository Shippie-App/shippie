import { describe, test, expect, beforeEach } from 'bun:test';

// In-memory localStorage mock (Bun runtime has no DOM by default)
class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null; }
}

(globalThis as unknown as Record<string, unknown>).localStorage = new MemoryStorage();

import {
  emptyState,
  loadState,
  saveState,
  localDate,
  STORAGE_KEY,
  OLD_KEY,
  markHintSeen,
  removeCustomThing,
  recordMoment,
  upsertCustomThing,
  addSymptom,
  removeSymptom,
  setEnergy,
} from './store';

describe('store round-trip', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('emptyState has version 2', () => {
    expect(emptyState().version).toBe(2);
  });

  test('round-trip: save and load', () => {
    const s = emptyState();
    s.days['2026-06-11'] = { date: '2026-06-11', things: {}, journal: [], mood: 'okay' };
    saveState(s);
    const loaded = loadState();
    expect(loaded.days['2026-06-11']?.mood).toBe('okay');
  });

  test('load heals mindful fields on older v1 state', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      days: {},
      adoptedWords: [],
      letters: [],
      dismissedObservations: [],
      ambient: [],
      exports: [],
    }));
    const loaded = loadState();
    expect(loaded.hintsSeen).toEqual([]);
    expect(loaded.moments).toEqual([]);
    expect(loaded.customThings).toEqual([]);
  });

  test('migration no-op when old key absent', () => {
    const s = loadState();
    expect(s.version).toBe(2);
    expect(Object.keys(s.days)).toHaveLength(0);
  });

  test('v1 → v2 migration preserves days and backfills new fields', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      days: { '2026-06-01': { date: '2026-06-01', mood: 'light', things: {}, journal: [] } },
      adoptedWords: [], letters: [], dismissedObservations: [], ambient: [], exports: [],
    }));
    const state = loadState();
    expect(state.version).toBe(2);
    expect(state.days['2026-06-01']?.mood).toBe('light'); // not lost
    expect(state.practices).toEqual([]);
    expect(state.aiConsent).toBe(false);
  });

  test('symptoms can be added and removed', () => {
    const s1 = addSymptom(emptyState(), '2026-06-25', 'headache', 1000);
    const sym = s1.days['2026-06-25']?.symptoms?.[0];
    expect(sym?.label).toBe('headache');
    const s2 = removeSymptom(s1, '2026-06-25', sym!.id);
    expect(s2.days['2026-06-25']?.symptoms?.length ?? 0).toBe(0);
  });

  test('energy is set in words and toggles off', () => {
    const s1 = setEnergy(emptyState(), '2026-06-25', 'steady');
    expect(s1.days['2026-06-25']?.energy).toBe('steady');
    const s2 = setEnergy(s1, '2026-06-25', 'steady');
    expect(s2.days['2026-06-25']?.energy).toBeUndefined();
  });

  test('water import from old key', () => {
    // old state had hydration entries — should map to water count
    const oldState = {
      entries: [
        { id: 'e1', kind: 'hydration', date: '2026-06-11', value: 1, amount: 250, createdAt: Date.now() }
      ],
      checkins: []
    };
    localStorage.setItem(OLD_KEY, JSON.stringify(oldState));
    const s = loadState();
    // water import: 1 old hydration entry → count 1 water thing
    const today = Object.values(s.days)[0];
    expect(today?.things['water']?.count).toBeGreaterThanOrEqual(1);
  });

  test('localDate returns YYYY-MM-DD format', () => {
    const d = localDate(new Date(2026, 5, 11)); // June 11, 2026
    expect(d).toBe('2026-06-11');
  });

  test('markHintSeen adds each hint once', () => {
    const first = markHintSeen(emptyState(), 'mood-words');
    const second = markHintSeen(first, 'mood-words');
    expect(first.hintsSeen).toEqual(['mood-words']);
    expect(second).toBe(first);
  });

  test('recordMoment appends mindful moments', () => {
    const s = recordMoment(emptyState(), 'breathe', 123);
    expect(s.moments).toEqual([{ kind: 'breathe', at: 123 }]);
  });

  test('custom things can be added, updated, and removed', () => {
    const added = upsertCustomThing(emptyState(), { id: 'thing-1', label: 'sat outside' });
    const updated = upsertCustomThing(added, { id: 'thing-1', label: 'sat in the sun' });
    const removed = removeCustomThing(updated, 'thing-1');
    expect(updated.customThings).toEqual([{ id: 'thing-1', label: 'sat in the sun' }]);
    expect(removed.customThings).toEqual([]);
  });
});
