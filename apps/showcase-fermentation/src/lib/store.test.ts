// store seeding / heal / round-trip tests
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

import { load, defaultState, STORAGE_KEY } from './store.ts';
import { seedBatches } from './seed.ts';
import type { FermentationState } from './types.ts';

const NOW = 1_700_000_000_000;

describe('store load()', () => {
  beforeEach(() => { localStorage.clear(); });

  it('returns an empty default when storage is empty', () => {
    const s = load(NOW);
    expect(s.version).toBe(1);
    expect(s.batches.length).toBe(0);
    expect(s.roomTempC).toBe(22);
    expect(s.scrubH).toBe(0);
    expect(s.selectedBatchId).toBeUndefined();
  });

  it('drops a dangling selectedBatchId', () => {
    const seeded = defaultState(NOW);
    const bad: FermentationState = { ...seeded, selectedBatchId: 'does-not-exist' };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bad));
    const s = load(NOW);
    expect(s.selectedBatchId).toBeUndefined();
  });

  it('keeps a valid selectedBatchId', () => {
    const seeded = { ...defaultState(NOW), batches: seedBatches(NOW) };
    const good: FermentationState = { ...seeded, selectedBatchId: seeded.batches[0]!.id };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(good));
    const s = load(NOW);
    expect(s.selectedBatchId).toBe(seeded.batches[0]!.id);
  });

  it('clamps roomTempC and scrubH to range', () => {
    const seeded = defaultState(NOW);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...seeded, roomTempC: 99, scrubH: -10 }),
    );
    const s = load(NOW);
    expect(s.roomTempC).toBe(30);
    expect(s.scrubH).toBe(0);
  });

  it('heals missing array fields on a batch', () => {
    const seeded = { ...defaultState(NOW), batches: seedBatches(NOW) };
    const broken = JSON.parse(JSON.stringify(seeded)) as Record<string, unknown>;
    (broken.batches as Array<Record<string, unknown>>)[0]!.stages = undefined;
    (broken.batches as Array<Record<string, unknown>>)[0]!.notes = undefined;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(broken));
    const s = load(NOW);
    expect(Array.isArray(s.batches[0]!.stages)).toBe(true);
    expect(Array.isArray(s.batches[0]!.notes)).toBe(true);
  });

  it('returns default state for a wrong version', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 99, batches: [] }));
    const s = load(NOW);
    expect(s.batches.length).toBe(0);
  });

  it('round-trips a saved state via the storage key', () => {
    const seeded = defaultState(NOW);
    seeded.batches = [
      {
        id: 'batch-one',
        name: 'Batch one',
        category: 'bread',
        categoryLabel: 'Bread',
        startedAt: NOW,
        formula: {},
        stages: [],
        interventions: [],
        notes: [],
        status: 'active',
      },
      {
        id: 'batch-two',
        name: 'Batch two',
        category: 'pizza',
        categoryLabel: 'Pizza',
        startedAt: NOW,
        formula: {},
        stages: [],
        interventions: [],
        notes: [],
        status: 'active',
      },
    ];
    const custom: FermentationState = {
      ...seeded,
      roomTempC: 25,
      scrubH: 12,
      selectedBatchId: seeded.batches[1]!.id,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
    const s = load(NOW);
    expect(s.roomTempC).toBe(25);
    expect(s.scrubH).toBe(12);
    expect(s.selectedBatchId).toBe(seeded.batches[1]!.id);
    expect(s.batches.length).toBe(2);
  });
});
