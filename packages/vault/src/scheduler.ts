/**
 * Debounced auto-backup. App calls `notifyChange()` after each local write; the
 * scheduler coalesces a burst into a single `vault.backup()` after a quiet
 * period. Failures surface via `onError` (the next change retries naturally).
 */
import type { Vault } from './vault';
import type { SnapshotStore } from '@shippie/local-runtime-contract';

export interface AutoBackupOpts {
  /** Quiet period before a backup fires (default 5000ms). */
  debounceMs?: number;
  setTimeoutImpl?: (fn: () => unknown, ms: number) => unknown;
  clearTimeoutImpl?: (handle: unknown) => void;
  onError?: (err: unknown) => void;
  /** Called when a backup begins (for "Saving…" UI). */
  onBackupStart?: () => void;
  /** Called when a backup settles (ok=true succeeded). */
  onBackupSettled?: (ok: boolean) => void;
}

export interface AutoBackup {
  /** Note that local data changed; schedules a debounced backup. */
  notifyChange(): void;
  /** Back up immediately (e.g. on app background / before close). */
  flush(): Promise<void>;
  /** Cancel any pending backup. */
  stop(): void;
}

export function createAutoBackup(
  vault: Vault,
  appSlug: string,
  store: SnapshotStore,
  opts: AutoBackupOpts = {},
): AutoBackup {
  const debounceMs = opts.debounceMs ?? 5000;
  const setT = opts.setTimeoutImpl ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = opts.clearTimeoutImpl ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let handle: unknown = null;
  let running = false;
  let pending = false;

  async function run(): Promise<void> {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    opts.onBackupStart?.();
    let ok = true;
    try {
      await vault.backup(appSlug, store);
    } catch (err) {
      ok = false;
      opts.onError?.(err);
    } finally {
      opts.onBackupSettled?.(ok);
      running = false;
      if (pending) {
        pending = false;
        await run();
      }
    }
  }

  return {
    notifyChange() {
      if (handle) clearT(handle);
      handle = setT(() => {
        handle = null;
        return run();
      }, debounceMs);
    },
    async flush() {
      if (handle) {
        clearT(handle);
        handle = null;
      }
      await run();
    },
    stop() {
      if (handle) {
        clearT(handle);
        handle = null;
      }
    },
  };
}
