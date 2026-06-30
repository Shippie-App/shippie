// apps/platform/src/lib/shell/shell-snapshot-store.ts
import type { SnapshotStore } from '@shippie/local-runtime-contract';
import {
  mergeShellState,
  encodeShellPayload,
  decodeShellPayload,
  type ShellSnapshotPayload,
  type ShellSlugEntry,
} from './shell-snapshot-state';
import type { LauncherMemory } from '$lib/stores/launcher-memory';

/**
 * Abstraction over `listAccountDock` / `setAccountDockEntry` so the store
 * is testable without D1. Pass `null` for anonymous (vault-only) users.
 *
 * For accountful users, the real adapter (wired in Task 3 / shell-backup.ts)
 * calls `/api/dock` GET/POST using the existing session-cookie-authenticated
 * endpoints — matching the fire-and-forget pattern in launcher-memory.ts.
 *
 * For anonymous phrase users (no `user_dock` row), pass `dockAdapter: null`.
 * The store becomes vault-only: snapshot/restore operate purely on
 * LauncherMemory without any D1 writes.
 */
export interface DockAdapter {
  list(): Promise<{ saved: string[]; removed: string[] }>;
  /**
   * Upsert a single slug. `action: 'remove'` = tombstone.
   * `savedAt` is the ISO timestamp to store as the row's `savedAt` column.
   */
  set(slug: string, action: 'save' | 'remove', savedAt: string): Promise<void>;
}

export interface ShellSnapshotStoreOpts {
  /** null = anonymous phrase user (vault-only, no D1 mirror). */
  dockAdapter: DockAdapter | null;
  /** Inject for testing; defaults to browser localStorage/store read. */
  readMemory: () => LauncherMemory;
  /** Inject for testing; defaults to in-memory + persist. */
  writeMemory: (m: LauncherMemory) => void;
  /** Inject for testing; defaults to `new Date().toISOString()`. */
  now?: () => string;
}

/**
 * SnapshotStore over the Shippie shell's launcher memory.
 *
 * - `snapshot()`: reads current LauncherMemory → builds ShellSnapshotPayload →
 *   encodes to bytes. For accountful users, also reads the D1 mirror and merges
 *   (so the vault snapshot includes any D1 rows that haven't reached this device yet).
 *
 * - `restore(bytes)`: decodes the vault snapshot → merges with current local
 *   memory (LWW via mergeShellState) → writes merged state back to LauncherMemory.
 *   For accountful users, also writes the merged slugs back to D1
 *   via the DockAdapter (D1 stays authoritative; vault is the cross-device carrier).
 *
 * Recents and launchCounts are NEVER included in the snapshot (Decision A1:
 * they are device-personal and must not be overwritten by a restore).
 */
export class ShellSnapshotStore implements SnapshotStore {
  private dockAdapter: DockAdapter | null;
  private readMemory: () => LauncherMemory;
  private writeMemory: (m: LauncherMemory) => void;
  private now: () => string;

  constructor(opts: ShellSnapshotStoreOpts) {
    this.dockAdapter = opts.dockAdapter;
    this.readMemory = opts.readMemory;
    this.writeMemory = opts.writeMemory;
    this.now = opts.now ?? (() => new Date().toISOString());
  }

  async snapshot(): Promise<Uint8Array> {
    const mem = this.readMemory();
    const now = this.now();

    // Start with local memory (saved slugs only — recents/launchCounts excluded).
    let slugs: ShellSlugEntry[] = [
      ...mem.saved.map((slug) => ({ slug, savedAt: now, removedAt: null as null })),
    ];

    // If accountful, merge in D1 state so remote saves/removes from other
    // devices that haven't reached this device's localStorage are included.
    if (this.dockAdapter) {
      const d1 = await this.dockAdapter.list();
      const d1Entries: ShellSlugEntry[] = [
        ...d1.saved.map((slug) => ({ slug, savedAt: now, removedAt: null as null })),
        ...d1.removed.map((slug) => ({ slug, savedAt: now, removedAt: now })),
      ];
      // Merge: LWW. Since listAccountDock doesn't return per-slug savedAt timestamps
      // (it only returns slug strings), we use `now` for both sides — meaning local
      // wins on tie (same timestamp). See ambiguity note below.
      //
      // AMBIGUITY NOTE (flagged for review): DockAdapter.list() currently returns
      // { saved: string[], removed: string[] } without per-slug savedAt timestamps.
      // This means snapshot() cannot perform a proper LWW merge between local memory
      // and D1 — it uses `now` for all D1 entries, so local state always wins on tie.
      // A more accurate merge would require extending DockAdapter.list() to return
      // per-slug savedAt (already stored in user_dock.saved_at). This is a known
      // limitation and is safe for Phase 3a because:
      //   1. restore() always writes winning entries back to D1 (D1 stays current)
      //   2. the vault snapshot is the carrier between devices, not the source of truth
      // Consider adding savedAt to DockAdapter.list() in a follow-up.
      const localPayload: ShellSnapshotPayload = {
        v: 1, updatedAt: now, slugs,
      };
      const d1Payload: ShellSnapshotPayload = {
        v: 1, updatedAt: now, slugs: d1Entries,
      };
      const { merged } = mergeShellState(localPayload, d1Payload);
      slugs = merged.slugs;
    }

    // Saved-apps only — recents and launchCounts are NOT in the payload (Decision A1).
    const payload: ShellSnapshotPayload = {
      v: 1,
      updatedAt: now,
      slugs,
    };

    return encodeShellPayload(payload);
  }

  async restore(bytes: Uint8Array): Promise<void> {
    const remote = decodeShellPayload(bytes);
    const mem = this.readMemory();
    const now = this.now();

    // Build a local payload from current memory (saved slugs only).
    const local: ShellSnapshotPayload = {
      v: 1,
      updatedAt: now,
      slugs: mem.saved.map((slug) => ({ slug, savedAt: now, removedAt: null as null })),
    };

    const { merged } = mergeShellState(local, remote);

    // Extract active (non-tombstoned) slugs for the launcher store, newest first.
    const activeSlugs = merged.slugs
      .filter((s) => s.removedAt === null)
      .sort((a, b) => (a.savedAt > b.savedAt ? -1 : 1))
      .map((s) => s.slug);

    // Merge only saved — preserve existing recents/launchCounts (device-personal, not in vault).
    const nextMemory: LauncherMemory = {
      saved: activeSlugs,
      pinned: activeSlugs, // deprecated alias kept in sync
      recents: mem.recents, // unchanged — not backed up (Decision A1)
      launchCounts: mem.launchCounts, // unchanged — not backed up (Decision A1)
    };
    this.writeMemory(nextMemory);

    // For accountful users, write the merged state back to D1 via the adapter.
    // D1 stays the reconciled source of truth; the vault snapshot is the carrier.
    if (this.dockAdapter) {
      for (const entry of merged.slugs) {
        const action = entry.removedAt !== null ? 'remove' : 'save';
        await this.dockAdapter.set(entry.slug, action, entry.savedAt);
      }
    }
  }
}
