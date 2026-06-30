/**
 * Browser-only factory for the shell backup controller.
 *
 * Call `createShellBackupController` in onMount after hydrateLauncherMemory()
 * and mergeAccountDock() have run. The controller's init() will auto-restore
 * the vault snapshot into the launcher if the vault is set up and the Dock
 * is empty (a new device signing in with a phrase).
 *
 * This file MUST NOT be imported on the server (Vault APIs are browser-only).
 *
 * Dock API shape wrapped here:
 *   GET  /api/dock → { saved: string[], removed: string[], degraded?: boolean }
 *   POST /api/dock { slug, action: 'save' | 'remove' } → { ok: true, slug, action }
 *
 * The POST `savedAt` parameter is intentionally NOT forwarded to the server —
 * `setAccountDockEntry` always uses `new Date().toISOString()` server-side.
 * The `savedAt` parameter on DockAdapter.set() exists only for testability
 * (so fake adapters can verify the correct timestamp flows through). The real
 * HTTP adapter correctly drops it and lets the server set its own timestamp.
 */
import { createBackupController, type BackupController } from '@shippie/vault';
import { ShellSnapshotStore } from './shell-snapshot-store';
import type { DockAdapter } from './shell-snapshot-store';
import {
  readLauncherMemory,
  writeLauncherMemory,
} from '$lib/stores/launcher-memory';

const SHELL_APP_SLUG = 'shippie-shell';

/**
 * Build the HTTP-backed DockAdapter for accountful users.
 *
 * GET /api/dock returns { saved: string[], removed: string[], degraded?: boolean }.
 * POST /api/dock accepts { slug, action } and returns { ok: true }.
 *
 * Uses the session cookie (already present on every same-site request).
 * Fire-and-forget on writes — mirrors the `syncDockChange` pattern in
 * launcher-memory.ts where localStorage is the truth and the server mirrors it.
 */
function makeFetchDockAdapter(): DockAdapter {
  return {
    async list() {
      try {
        const res = await fetch('/api/dock', { credentials: 'include' });
        if (!res.ok) return { saved: [], removed: [] };
        const data = (await res.json()) as {
          saved?: string[];
          removed?: string[];
          degraded?: boolean;
        };
        if (data.degraded) return { saved: [], removed: [] };
        return {
          saved: Array.isArray(data.saved) ? data.saved : [],
          removed: Array.isArray(data.removed) ? data.removed : [],
        };
      } catch {
        return { saved: [], removed: [] };
      }
    },

    async set(slug, action) {
      // Fire-and-forget: localStorage already holds the truth; a failed or
      // offline sync never blocks the UI (same as syncDockChange in launcher-memory.ts).
      // Note: `savedAt` is intentionally not forwarded — the server sets its own
      // timestamp via new Date().toISOString() inside setAccountDockEntry.
      void fetch('/api/dock', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, action }),
        keepalive: true,
      }).catch(() => {
        // Offline / signed-out: local save stands; next online load reconciles.
      });
    },
  };
}

export interface ShellBackupControllerOpts {
  /**
   * From data.user.isAnonymous (passed via dock +page.server.ts load data).
   * When true, the DockAdapter is omitted and the store is vault-only —
   * no D1 mirror for anonymous phrase users.
   */
  isAnonymous: boolean;
}

/**
 * Creates and returns a BackupController for the Shippie shell.
 *
 * Wire into the dock page's onMount AFTER hydrateLauncherMemory() and
 * mergeAccountDock() have run (so that isEmpty() reflects the hydrated state):
 *
 *   const shellController = createShellBackupController({ isAnonymous: ... });
 *   void shellController.init();
 *
 * Call `shellController.notifyChange()` wherever a save/remove happens —
 * i.e., after saveAppToDock() / removeSavedApp() / toggleSavedApp() calls.
 * This triggers a debounced vault backup.
 *
 * Call `shellController.erase()` client-side when account erasure succeeds
 * (see eraseShellBackupClientSide in shell-backup-erase.ts).
 */
export function createShellBackupController(
  opts: ShellBackupControllerOpts,
): BackupController {
  const dockAdapter = opts.isAnonymous ? null : makeFetchDockAdapter();

  const store = new ShellSnapshotStore({
    dockAdapter,
    readMemory: readLauncherMemory,
    writeMemory: writeLauncherMemory,
  });

  return createBackupController({
    appSlug: SHELL_APP_SLUG,
    store,
    isEmpty: () => {
      const mem = readLauncherMemory();
      // A fresh device with no saved apps triggers an auto-restore on init().
      // Recents are NOT checked — they are device-personal and should not
      // cause a false-positive restore on a deliberately empty Dock (Decision A4).
      return mem.saved.length === 0;
    },
  });
}
