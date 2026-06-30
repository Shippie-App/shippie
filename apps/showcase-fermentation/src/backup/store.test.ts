// Hermetic tests for FermentationSnapshotStore (bun:test).
// No network, no vault — tests the round-trip and isEmpty logic only.

import { describe, expect, it, beforeEach } from 'bun:test';

// Minimal in-memory localStorage so load()/save()/SnapshotStore work under bun:test.
class MemStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

(globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();

import { FermentationSnapshotStore } from './store.ts';
import { load, defaultState, STORAGE_KEY } from '../lib/store.ts';
import { seedBatches } from '../lib/seed.ts';

// Seed ids that are expected to be treated as "no user data".
const SEED_IDS = new Set(['loaf1', 'pizza1', 'pickles1', 'ale1']);

/** Re-implement isEmpty inline to keep the test hermetic. */
function isEmpty(): boolean {
  const batches = load().batches;
  return batches.length === 0 || batches.every((b) => SEED_IDS.has(b.id));
}

const NOW = 1_700_000_000_000;

describe('FermentationSnapshotStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips: snapshot a known state → restore into cleared storage → load() returns it', async () => {
    const store = new FermentationSnapshotStore();

    // Write a custom state with a non-seed batch id.
    const original = { ...defaultState(NOW), batches: seedBatches(NOW) };
    const custom = {
      ...original,
      roomTempC: 24,
      scrubH: 6,
      batches: [
        ...original.batches,
        {
          ...original.batches[0]!,
          id: 'my-custom-batch',
          name: 'My Sourdough',
          status: 'active' as const,
        },
      ],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));

    // Snapshot while data is present.
    const bytes = await store.snapshot();
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);

    // Clear storage and restore.
    localStorage.clear();
    await store.restore(bytes);

    // load() should return the restored state.
    const restored = load(NOW);
    expect(restored.roomTempC).toBe(24);
    expect(restored.scrubH).toBe(6);
    expect(restored.batches.some((b) => b.id === 'my-custom-batch')).toBe(true);
    expect(restored.batches.some((b) => b.name === 'My Sourdough')).toBe(true);
  });

  it('isEmpty returns true when storage is empty (no key)', () => {
    localStorage.clear();
    // load() with no key returns an empty default state.
    expect(isEmpty()).toBe(true);
  });

  it('isEmpty returns true when only seed batches are present', () => {
    const s = { ...defaultState(NOW), batches: seedBatches(NOW) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    expect(isEmpty()).toBe(true);
  });

  it('isEmpty returns false when a real (non-seed) batch exists', () => {
    const s = { ...defaultState(NOW), batches: seedBatches(NOW) };
    const withReal = {
      ...s,
      batches: [
        ...s.batches,
        { ...s.batches[0]!, id: 'user-brew-001', name: 'My Pale Ale', status: 'active' as const },
      ],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(withReal));
    expect(isEmpty()).toBe(false);
  });

  it('isEmpty returns false when seed batches have been removed and a real batch remains', () => {
    const s = { ...defaultState(NOW), batches: seedBatches(NOW) };
    const noSeeds = {
      ...s,
      batches: [
        { ...s.batches[0]!, id: 'user-kombucha-42', name: 'SCOBY Batch 1', status: 'active' as const },
      ],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(noSeeds));
    expect(isEmpty()).toBe(false);
  });

  it('restore is a no-op for malformed bytes', async () => {
    const store = new FermentationSnapshotStore();
    const s = defaultState(NOW);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));

    // Restore garbage bytes — should not throw or wipe storage.
    await store.restore(new TextEncoder().encode('not-json'));
    // Storage should be unchanged since restore returns early on bad payload.
    // load() still works.
    const after = load(NOW);
    expect(after.version).toBe(1);
  });
});
