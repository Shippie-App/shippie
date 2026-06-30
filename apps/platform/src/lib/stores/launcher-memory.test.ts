import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { get } from 'svelte/store';
import {
  clearLauncherMemory,
  flushPendingDockMutations,
  hydrateLauncherMemory,
  launcherMemory,
  mergeAccountDock,
  removeSavedApp,
  saveAppToDock,
  toggleSavedApp,
  togglePinnedApp,
  type LauncherMemory,
} from './launcher-memory';

const emptyMemory: LauncherMemory = { saved: [], pinned: [], recents: [], launchCounts: {} };
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalFetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

function stubGlobal(name: 'document' | 'fetch' | 'localStorage' | 'navigator' | 'window', value: unknown) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
}

function restoreGlobal(name: 'document' | 'fetch' | 'localStorage' | 'navigator' | 'window', descriptor: PropertyDescriptor | undefined) {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    delete (globalThis as Record<string, unknown>)[name];
  }
}

function installCookieDocument() {
  let cookie = '';
  stubGlobal('document', {
    get cookie() {
      return cookie;
    },
    set cookie(value: string) {
      cookie = value.split(';')[0] ?? '';
    },
  });
}

describe('launcher memory', () => {
  beforeEach(() => {
    launcherMemory.set(emptyMemory);
    installCookieDocument();
  });

  afterEach(() => {
    launcherMemory.set(emptyMemory);
    restoreGlobal('document', originalDocumentDescriptor);
    restoreGlobal('fetch', originalFetchDescriptor);
    restoreGlobal('localStorage', originalLocalStorageDescriptor);
    restoreGlobal('navigator', originalNavigatorDescriptor);
    restoreGlobal('window', originalWindowDescriptor);
  });

  test('saving updates the in-memory row even when localStorage throws', () => {
    stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('storage blocked');
      },
    });

    saveAppToDock('crewtrip');

    expect(get(launcherMemory).saved).toEqual(['crewtrip']);
    expect(get(launcherMemory).pinned).toEqual(['crewtrip']);
  });

  test('uses a cookie backup so mobile/PWA storage quirks do not lose saved tools', () => {
    stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('storage blocked');
      },
    });

    saveAppToDock('crewtrip');
    launcherMemory.set(emptyMemory);
    hydrateLauncherMemory();

    expect(get(launcherMemory).saved).toEqual(['crewtrip']);
  });

  test('migrates legacy pinned tools into saved', () => {
    stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ pinned: ['crewtrip'], recents: [], launchCounts: {} }),
      setItem: () => {},
    });

    hydrateLauncherMemory();

    expect(get(launcherMemory).saved).toEqual(['crewtrip']);
    expect(get(launcherMemory).pinned).toEqual(['crewtrip']);
  });

  test('does not drop legacy pinned tools when saved exists but is empty', () => {
    stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ saved: [], pinned: ['crewtrip'], recents: [], launchCounts: {} }),
      setItem: () => {},
    });

    hydrateLauncherMemory();

    expect(get(launcherMemory).saved).toEqual(['crewtrip']);
    expect(get(launcherMemory).pinned).toEqual(['crewtrip']);
  });

  test('migrates legacy launchedAt recents into lastOpened recents', () => {
    stubGlobal('localStorage', {
      getItem: () =>
        JSON.stringify({
          saved: [],
          pinned: [],
          recents: [{ slug: 'crewtrip', launchedAt: 1_796_163_840_000 }],
          launchCounts: {},
        }),
      setItem: () => {},
    });

    hydrateLauncherMemory();

    expect(get(launcherMemory).recents).toEqual([
      { slug: 'crewtrip', lastOpened: '2026-12-01T22:24:00.000Z' },
    ]);
  });

  test('togglePinnedApp remains a compatibility alias for saved', () => {
    togglePinnedApp('crewtrip');
    expect(get(launcherMemory).saved).toEqual(['crewtrip']);
    toggleSavedApp('crewtrip');
    expect(get(launcherMemory).saved).toEqual([]);
  });

  test('removes saved tools without touching recents', () => {
    launcherMemory.set({
      saved: ['crewtrip'],
      pinned: ['crewtrip'],
      recents: [{ slug: 'crewtrip', lastOpened: new Date().toISOString() }],
      launchCounts: { crewtrip: 2 },
    });

    removeSavedApp('crewtrip');

    expect(get(launcherMemory).saved).toEqual([]);
    expect(get(launcherMemory).recents).toHaveLength(1);
  });

  test('can clear local launcher memory', () => {
    launcherMemory.set({
      saved: ['crewtrip'],
      pinned: ['crewtrip'],
      recents: [{ slug: 'crewtrip', lastOpened: new Date().toISOString() }],
      launchCounts: { crewtrip: 2 },
    });

    clearLauncherMemory();

    expect(get(launcherMemory)).toEqual(emptyMemory);
  });

  test('queues account dock mutations offline and flushes them when online', async () => {
    const storage = memoryLocalStorage();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    stubGlobal('localStorage', storage);
    stubGlobal('window', { addEventListener: vi.fn() });
    stubGlobal('navigator', { onLine: false });
    stubGlobal('fetch', fetchMock);

    saveAppToDock('palate');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem('shippie:launcher:dock-mutations:v1') ?? '[]')).toMatchObject([
      { slug: 'palate', action: 'save' },
    ]);

    stubGlobal('navigator', { onLine: true });
    await flushPendingDockMutations();

    expect(fetchMock).toHaveBeenCalledWith('/api/dock', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ slug: 'palate', action: 'save' }),
    }));
    expect(storage.getItem('shippie:launcher:dock-mutations:v1')).toBeNull();
  });

  describe('mergeAccountDock (cross-device)', () => {
    test('seeds a fresh device with the account dock', () => {
      stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
      mergeAccountDock(['palate', 'golazo'], []);
      expect(get(launcherMemory).saved).toEqual(['palate', 'golazo']);
      expect(get(launcherMemory).pinned).toEqual(['palate', 'golazo']);
    });

    test('unions account saves with local-only saves, account first, deduped', () => {
      stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
      launcherMemory.set({ ...emptyMemory, saved: ['coffee', 'golazo'], pinned: ['coffee', 'golazo'] });
      mergeAccountDock(['palate', 'golazo'], []);
      expect(get(launcherMemory).saved).toEqual(['palate', 'golazo', 'coffee']);
    });

    test('a tombstone removes a locally-saved slug (cross-device remove)', () => {
      stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
      launcherMemory.set({ ...emptyMemory, saved: ['coffee', 'golazo'], pinned: ['coffee', 'golazo'] });
      mergeAccountDock(['palate'], ['golazo']);
      expect(get(launcherMemory).saved).toEqual(['palate', 'coffee']);
    });

    test('is a no-op when the merged set already matches', () => {
      let writes = 0;
      stubGlobal('localStorage', { getItem: () => null, setItem: () => { writes += 1; } });
      launcherMemory.set({ ...emptyMemory, saved: ['palate'], pinned: ['palate'] });
      mergeAccountDock(['palate'], []);
      expect(get(launcherMemory).saved).toEqual(['palate']);
      expect(writes).toBe(0);
    });
  });
});

function memoryLocalStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}
