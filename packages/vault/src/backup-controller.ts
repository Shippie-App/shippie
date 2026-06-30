/**
 * Reusable, framework-agnostic backup controller. Owns the active Vault +
 * auto-backup scheduler + a small observable status, so any write site can
 * trigger a debounced backup and any component can react to "✓ backed up"
 * reassurance. Extracted from showcase-wayfarer — no wayfarer-specific bits.
 */
import { Vault, type VaultOpts } from './vault';
import { createAutoBackup, type AutoBackup } from './scheduler';
import type { SnapshotStore } from '@shippie/local-runtime-contract';

export type BackupPhase = 'off' | 'idle' | 'saving' | 'saved' | 'error';

export interface BackupSnapshot {
  enabled: boolean;
  phase: BackupPhase;
  lastSavedAt: number | null;
}

export interface BackupControllerOpts {
  appSlug: string;
  store: SnapshotStore;
  vaultOpts?: VaultOpts;
  isEmpty?: () => boolean | Promise<boolean>;
  debounceMs?: number;
  onSnapshotChange?: (snapshot: BackupSnapshot) => void;
}

export interface BackupController {
  subscribe(fn: () => void): () => void;
  getSnapshot(): BackupSnapshot;
  init(): Promise<void>;
  startTurnOn(): Promise<string>;
  confirmFirstBackup(): Promise<void>;
  restore(phrase: string): Promise<boolean>;
  backupNow(): Promise<void>;
  notifyChange(): void;
  recoveryPhrase(): string | null;
  createTransfer(origin?: string): Promise<string>;
  status(): Promise<{ backedUp: boolean; updatedAt?: string }>;
  forgetDevice(): Promise<void>;
  erase(): Promise<void>;
}

export function createBackupController(opts: BackupControllerOpts): BackupController {
  let vault: Vault | null = null;
  let auto: AutoBackup | null = null;
  let restoring = false;

  let snap: BackupSnapshot = { enabled: false, phase: 'off', lastSavedAt: null };
  const listeners = new Set<() => void>();

  function setSnap(patch: Partial<BackupSnapshot>): void {
    snap = { ...snap, ...patch };
    opts.onSnapshotChange?.(snap);
    for (const fn of listeners) fn();
  }

  function attach(v: Vault): void {
    auto?.stop();
    vault = v;
    auto = createAutoBackup(v, opts.appSlug, opts.store, {
      debounceMs: opts.debounceMs ?? 3500,
      onBackupStart: () => setSnap({ phase: 'saving' }),
      onBackupSettled: (ok) =>
        setSnap(ok ? { phase: 'saved', lastSavedAt: Date.now() } : { phase: 'error' }),
    });
    setSnap({ enabled: true, phase: snap.lastSavedAt ? 'saved' : 'idle' });
  }

  async function backupNow(): Promise<void> {
    await auto?.flush();
  }

  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    getSnapshot(): BackupSnapshot {
      return snap;
    },

    async init(): Promise<void> {
      try {
        const v = await Vault.resume(opts.vaultOpts);
        if (v) {
          attach(v);
          const s = await v.status(opts.appSlug);
          if (s.backedUp) {
            setSnap({
              phase: 'saved',
              lastSavedAt: s.updatedAt
                ? isNaN(Date.parse(s.updatedAt))
                  ? Date.now()
                  : Date.parse(s.updatedAt)
                : Date.now(),
            });
            if (opts.isEmpty && (await opts.isEmpty())) {
              restoring = true;
              try {
                await v.restoreApp(opts.appSlug, opts.store);
              } finally {
                restoring = false;
              }
            }
          }
        }
      } catch {
        /* stay off */
      }
    },

    async startTurnOn(): Promise<string> {
      const { vault: v, mnemonic } = await Vault.create(opts.vaultOpts);
      vault = v;
      return mnemonic;
    },

    async confirmFirstBackup(): Promise<void> {
      if (!vault) return;
      attach(vault);
      await backupNow();
    },

    async restore(phrase: string): Promise<boolean> {
      const v = await Vault.restore(phrase, opts.vaultOpts);
      vault = v;
      restoring = true;
      let ok = false;
      try {
        ok = await v.restoreApp(opts.appSlug, opts.store);
      } finally {
        restoring = false;
      }
      attach(v);
      setSnap({ phase: 'saved', lastSavedAt: Date.now() });
      return ok;
    },

    async backupNow(): Promise<void> {
      await backupNow();
    },

    notifyChange(): void {
      if (!restoring) auto?.notifyChange();
    },

    recoveryPhrase(): string | null {
      return vault?.recoveryPhrase ?? null;
    },

    async createTransfer(origin?: string): Promise<string> {
      if (!vault) throw new Error('not signed in');
      const { url } = await vault.createTransfer({
        origin: origin ?? (typeof location !== 'undefined' ? location.origin : ''),
      });
      return url;
    },

    async status(): Promise<{ backedUp: boolean; updatedAt?: string }> {
      return vault ? vault.status(opts.appSlug) : { backedUp: false };
    },

    async forgetDevice(): Promise<void> {
      auto?.stop();
      auto = null;
      await vault?.forgetDevice().catch(() => {});
      vault = null;
      setSnap({ enabled: false, phase: 'off', lastSavedAt: null });
    },

    async erase(): Promise<void> {
      auto?.stop();
      auto = null;
      await vault?.erase().catch(() => {});
      vault = null;
      setSnap({ enabled: false, phase: 'off', lastSavedAt: null });
    },
  };
}
