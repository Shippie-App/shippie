// apps/platform/src/lib/shell/shell-snapshot-store.test.ts
import { describe, expect, it } from 'vitest';
import { ShellSnapshotStore } from './shell-snapshot-store';
import type { DockAdapter } from './shell-snapshot-store';
import type { LauncherMemory } from '$lib/stores/launcher-memory';

const DEFAULT_MEMORY: LauncherMemory = {
  saved: [],
  pinned: [],
  recents: [],
  launchCounts: {},
};

function makeFakeDock(
  initial: { saved: string[]; removed: string[] } = { saved: [], removed: [] },
): DockAdapter & { calls: Array<{ slug: string; action: string; savedAt: string }> } {
  let state = { saved: [...initial.saved], removed: [...initial.removed] };
  const calls: Array<{ slug: string; action: string; savedAt: string }> = [];
  return {
    calls,
    async list() {
      return { saved: [...state.saved], removed: [...state.removed] };
    },
    async set(slug, action, savedAt) {
      calls.push({ slug, action, savedAt });
      if (action === 'save') {
        state.removed = state.removed.filter((s) => s !== slug);
        if (!state.saved.includes(slug)) state.saved = [slug, ...state.saved];
      } else {
        state.saved = state.saved.filter((s) => s !== slug);
        if (!state.removed.includes(slug)) state.removed = [slug, ...state.removed];
      }
    },
  };
}

describe('ShellSnapshotStore — anonymous (no dock adapter)', () => {
  it('snapshot encodes saved slugs only (no recents, no launchCounts)', async () => {
    let memory: LauncherMemory = {
      saved: ['golazo', 'palate'],
      pinned: ['golazo', 'palate'],
      recents: [{ slug: 'golazo', lastOpened: '2026-06-25T10:00:00Z' }],
      launchCounts: { golazo: 3 },
    };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T10:00:00Z',
    });
    const bytes = await store.snapshot();
    expect(bytes).toBeInstanceOf(Uint8Array);
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    expect(parsed.v).toBe(1);
    expect(parsed.slugs.map((s: { slug: string }) => s.slug)).toEqual(['golazo', 'palate']);
    // recents and launchCounts are NOT in the payload — saved apps only (Decision A1)
    expect(parsed.recents).toBeUndefined();
    expect(parsed.launchCounts).toBeUndefined();
  });

  it('snapshot → restore round-trips saved apps', async () => {
    let memory: LauncherMemory = {
      saved: ['golazo', 'palate'],
      pinned: ['golazo', 'palate'],
      recents: [],
      launchCounts: {},
    };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T10:00:00Z',
    });
    const bytes = await store.snapshot();

    // Reset memory to empty (simulates a new device).
    memory = { ...DEFAULT_MEMORY };

    await store.restore(bytes);
    expect(memory.saved).toContain('golazo');
    expect(memory.saved).toContain('palate');
  });

  it('restore MERGES — a locally-saved app not in the payload survives', async () => {
    let memory: LauncherMemory = {
      saved: ['local-only-app'],
      pinned: ['local-only-app'],
      recents: [],
      launchCounts: {},
    };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T10:00:00Z',
    });

    // Payload from vault only has 'golazo', not 'local-only-app'.
    const remotePayload = {
      v: 1,
      updatedAt: '2026-06-25T09:00:00Z',
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T09:00:00Z', removedAt: null }],
    };
    await store.restore(new TextEncoder().encode(JSON.stringify(remotePayload)));

    // Both the local-only app AND the vault app should be present.
    expect(memory.saved).toContain('golazo');
    expect(memory.saved).toContain('local-only-app');
  });

  it('restore writes merged saved slugs to local memory; preserves existing recents/launchCounts', async () => {
    let memory: LauncherMemory = {
      saved: [],
      pinned: [],
      recents: [{ slug: 'wayfarer', lastOpened: '2026-06-25T08:00:00Z' }],
      launchCounts: { wayfarer: 2 },
    };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T11:00:00Z',
    });

    // Simulate a vault snapshot from another device (slugs only — no recents/launchCounts).
    const remotePayload = {
      v: 1,
      updatedAt: '2026-06-25T10:00:00Z',
      slugs: [
        { slug: 'golazo', savedAt: '2026-06-25T10:00:00Z', removedAt: null },
        { slug: 'coffee', savedAt: '2026-06-25T09:00:00Z', removedAt: null },
      ],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(remotePayload));
    await store.restore(bytes);

    expect(memory.saved).toContain('golazo');
    expect(memory.saved).toContain('coffee');
    // Recents and launchCounts are preserved from before restore (device-personal)
    expect(memory.recents).toHaveLength(1);
    expect(memory.recents[0].slug).toBe('wayfarer');
    expect(memory.launchCounts.wayfarer).toBe(2);
  });

  it('restore respects tombstones — tombstoned slug is removed from saved', async () => {
    let memory: LauncherMemory = {
      saved: ['palate'],
      pinned: ['palate'],
      recents: [],
      launchCounts: {},
    };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T09:00:00Z', // local is older
    });

    // Remote tombstones palate with a later timestamp.
    const remotePayload = {
      v: 1,
      updatedAt: '2026-06-25T11:00:00Z',
      slugs: [
        { slug: 'palate', savedAt: '2026-06-25T11:00:00Z', removedAt: '2026-06-25T11:00:00Z' },
      ],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(remotePayload));
    await store.restore(bytes);

    expect(memory.saved).not.toContain('palate');
  });

  it('restore rejects invalid bytes', async () => {
    let memory: LauncherMemory = { ...DEFAULT_MEMORY };
    const store = new ShellSnapshotStore({
      dockAdapter: null,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
    });
    await expect(store.restore(new TextEncoder().encode('{"v":2}'))).rejects.toThrow(
      'invalid ShellSnapshotPayload',
    );
  });
});

describe('ShellSnapshotStore — accountful (with dock adapter)', () => {
  it('snapshot merges local memory with D1 state', async () => {
    const dock = makeFakeDock({
      saved: ['coffee'], // D1 has coffee (not in local memory)
      removed: ['oldtool'],
    });
    let memory: LauncherMemory = {
      saved: ['golazo'], // local has golazo
      pinned: ['golazo'],
      recents: [],
      launchCounts: {},
    };
    const store = new ShellSnapshotStore({
      dockAdapter: dock,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T10:00:00Z',
    });
    const bytes = await store.snapshot();
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    const slugs = parsed.slugs.map((s: { slug: string }) => s.slug);
    expect(slugs).toContain('golazo');
    expect(slugs).toContain('coffee');
    // oldtool is tombstoned in D1 — it should appear as a tombstone
    const oldtool = parsed.slugs.find(
      (s: { slug: string; removedAt: string | null }) => s.slug === 'oldtool',
    );
    expect(oldtool?.removedAt).not.toBeNull();
  });

  it('restore writes active slugs back to D1 adapter', async () => {
    const dock = makeFakeDock();
    let memory: LauncherMemory = { ...DEFAULT_MEMORY };
    const store = new ShellSnapshotStore({
      dockAdapter: dock,
      readMemory: () => memory,
      writeMemory: (m) => {
        memory = m;
      },
      now: () => '2026-06-25T11:00:00Z',
    });

    const remotePayload = {
      v: 1,
      updatedAt: '2026-06-25T10:00:00Z',
      slugs: [
        { slug: 'golazo', savedAt: '2026-06-25T10:00:00Z', removedAt: null },
        { slug: 'palate', savedAt: '2026-06-25T09:00:00Z', removedAt: '2026-06-25T09:00:00Z' },
      ],
    };
    await store.restore(new TextEncoder().encode(JSON.stringify(remotePayload)));

    expect(memory.saved).toContain('golazo');
    expect(memory.saved).not.toContain('palate');

    // D1 adapter must have received the write calls.
    const golazoCall = dock.calls.find((c) => c.slug === 'golazo');
    expect(golazoCall?.action).toBe('save');
    const palateCall = dock.calls.find((c) => c.slug === 'palate');
    expect(palateCall?.action).toBe('remove');
  });
});
