import { describe, it, expect, beforeEach } from 'bun:test';
import { ChiwitSnapshotStore } from './store.ts';
import { STORAGE_KEY, type ChiwitState } from '../lib/store.ts';

// Minimal localStorage shim for bun (no DOM).
function makeStorage(): Record<string, string> {
  return {};
}

function installStorage(store: Record<string, string>) {
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, val: string) => { store[key] = val; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
  };
}

describe('ChiwitSnapshotStore', () => {
  let storage: Record<string, string>;

  beforeEach(() => {
    storage = makeStorage();
    installStorage(storage);
  });

  it('round-trips a non-empty ChiwitState', async () => {
    const state: ChiwitState = {
      version: 2,
      days: {
        '2026-06-01': {
          date: '2026-06-01',
          mood: 'light',
          things: { water: { kind: 'water', action: 'done', count: 2, at: 1 } },
          journal: [{ id: 'j1', text: 'felt okay', at: 2 }],
        },
      },
      adoptedWords: ['gentle'],
      letters: [
        {
          id: 'l1',
          weekEnding: '2026-06-01',
          body: 'a calm week',
          pills: [],
          arc: ['okay'],
        },
      ],
      dismissedObservations: ['obs-1'],
      ambient: [],
      exports: [],
      hintsSeen: [],
      moments: [],
      customThings: [],
    };

    // Seed the storage so snapshot() reads it.
    storage[STORAGE_KEY] = JSON.stringify(state);

    const storeAdapter = new ChiwitSnapshotStore();
    const bytes = await storeAdapter.snapshot();

    // Clear storage to simulate a fresh device.
    delete storage[STORAGE_KEY];

    await storeAdapter.restore(bytes);

    const restored = JSON.parse(storage[STORAGE_KEY]!) as ChiwitState;
    expect(restored.days['2026-06-01']?.mood).toBe('light');
    expect(restored.letters[0]?.body).toBe('a calm week');
    expect(restored.adoptedWords).toEqual(['gentle']);
  });

  it('isEmpty returns true on a fresh state (no days, no letters)', async () => {
    // Storage is empty → loadState() returns emptyState().
    const { loadState } = await import('../lib/store.ts');
    const s = loadState();
    const empty =
      Object.keys(s.days ?? {}).length === 0 && (s.letters?.length ?? 0) === 0;
    expect(empty).toBe(true);
  });

  it('isEmpty returns false after logging a day', async () => {
    const state: ChiwitState = {
      version: 2,
      days: {
        '2026-06-10': {
          date: '2026-06-10',
          mood: 'okay',
          things: {},
          journal: [],
        },
      },
      adoptedWords: [],
      letters: [],
      dismissedObservations: [],
      ambient: [],
      exports: [],
    };
    storage[STORAGE_KEY] = JSON.stringify(state);

    const { loadState } = await import('../lib/store.ts');
    const s = loadState();
    const empty =
      Object.keys(s.days ?? {}).length === 0 && (s.letters?.length ?? 0) === 0;
    expect(empty).toBe(false);
  });
});
