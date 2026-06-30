// apps/platform/src/lib/shell/shell-snapshot-state.test.ts
import { describe, expect, it } from 'vitest';
import {
  mergeShellState,
  encodeShellPayload,
  decodeShellPayload,
  type ShellSnapshotPayload,
} from './shell-snapshot-state';

// Saved-apps only: no recents, no launchCounts in the payload.
function makePayload(
  updatedAt: string,
  overrides: Partial<Omit<ShellSnapshotPayload, 'v' | 'updatedAt'>> = {},
): ShellSnapshotPayload {
  return {
    v: 1,
    updatedAt,
    slugs: [],
    ...overrides,
  };
}

describe('mergeShellState', () => {
  it('local slug wins when local savedAt is later', () => {
    const local = makePayload('2026-06-25T10:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T10:00:00Z', removedAt: null }],
    });
    const remote = makePayload('2026-06-25T09:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T09:00:00Z', removedAt: null }],
    });
    const { merged, remoteWon } = mergeShellState(local, remote);
    expect(merged.slugs[0].savedAt).toBe('2026-06-25T10:00:00Z');
    expect(remoteWon).toBe(false);
  });

  it('remote slug wins when remote savedAt is later', () => {
    const local = makePayload('2026-06-25T09:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T09:00:00Z', removedAt: null }],
    });
    const remote = makePayload('2026-06-25T11:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T11:00:00Z', removedAt: null }],
    });
    const { merged, remoteWon } = mergeShellState(local, remote);
    expect(merged.slugs[0].savedAt).toBe('2026-06-25T11:00:00Z');
    expect(remoteWon).toBe(true);
  });

  it('tombstone from remote beats active local when remote savedAt is later', () => {
    const local = makePayload('2026-06-25T09:00:00Z', {
      slugs: [{ slug: 'palate', savedAt: '2026-06-24T08:00:00Z', removedAt: null }],
    });
    const remote = makePayload('2026-06-25T11:00:00Z', {
      slugs: [
        { slug: 'palate', savedAt: '2026-06-25T11:00:00Z', removedAt: '2026-06-25T11:00:00Z' },
      ],
    });
    const { merged } = mergeShellState(local, remote);
    const entry = merged.slugs.find((s) => s.slug === 'palate');
    expect(entry?.removedAt).not.toBeNull();
  });

  it('tombstone from local beats active remote when local savedAt is later', () => {
    const local = makePayload('2026-06-25T11:00:00Z', {
      slugs: [
        { slug: 'palate', savedAt: '2026-06-25T11:00:00Z', removedAt: '2026-06-25T11:00:00Z' },
      ],
    });
    const remote = makePayload('2026-06-25T09:00:00Z', {
      slugs: [{ slug: 'palate', savedAt: '2026-06-25T09:00:00Z', removedAt: null }],
    });
    const { merged } = mergeShellState(local, remote);
    const entry = merged.slugs.find((s) => s.slug === 'palate');
    expect(entry?.removedAt).not.toBeNull();
  });

  it('slug only in remote is included in merged output', () => {
    const local = makePayload('2026-06-25T09:00:00Z');
    const remote = makePayload('2026-06-25T10:00:00Z', {
      slugs: [{ slug: 'coffee', savedAt: '2026-06-25T10:00:00Z', removedAt: null }],
    });
    const { merged, remoteWon } = mergeShellState(local, remote);
    expect(merged.slugs.map((s) => s.slug)).toContain('coffee');
    expect(remoteWon).toBe(true);
  });

  it('slug only in local is preserved in merged output', () => {
    const local = makePayload('2026-06-25T10:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T10:00:00Z', removedAt: null }],
    });
    const remote = makePayload('2026-06-25T09:00:00Z');
    const { merged } = mergeShellState(local, remote);
    expect(merged.slugs.map((s) => s.slug)).toContain('golazo');
  });

  // NOTE: recents and launchCounts tests removed — these fields are NOT in the payload.
  // (Scope = saved apps only per Decision A1.)

  it('updatedAt is the later of the two inputs', () => {
    const local = makePayload('2026-06-25T09:00:00Z');
    const remote = makePayload('2026-06-25T11:00:00Z');
    const { merged } = mergeShellState(local, remote);
    expect(merged.updatedAt).toBe('2026-06-25T11:00:00Z');
  });

  it('encode → decode round-trip preserves payload (slugs only)', () => {
    const payload = makePayload('2026-06-25T10:00:00Z', {
      slugs: [{ slug: 'golazo', savedAt: '2026-06-25T10:00:00Z', removedAt: null }],
    });
    const decoded = decodeShellPayload(encodeShellPayload(payload));
    expect(decoded).toEqual(payload);
  });

  it('decodeShellPayload throws on invalid bytes', () => {
    expect(() => decodeShellPayload(new TextEncoder().encode('{"v":2}'))).toThrow(
      'invalid ShellSnapshotPayload',
    );
  });
});
