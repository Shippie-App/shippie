/**
 * App-wide backup controller (singleton). Owns the active Vault + auto-backup
 * scheduler + a small observable status, so any write site can trigger a
 * debounced backup and any component can show "✓ backed up" reassurance.
 */
import { Vault, createAutoBackup, type AutoBackup } from '@shippie/vault';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { WayfarerBackupStore } from './store.ts';
import { wrapDbWithBackupNotify } from './db-proxy.ts';
import { TRIPS_TABLE } from '../db/schema.ts';
import { createIdentitySync, type IdentitySync } from '../sync/identity-sync.ts';
import { bindTripDoc, type BoundTripDoc } from '../sync/bind-trip.ts';

export type BackupPhase = 'off' | 'idle' | 'saving' | 'saved' | 'error';

export interface BackupSnapshot {
  enabled: boolean;
  phase: BackupPhase;
  lastSavedAt: number | null;
  syncPeers: number;
  dataRevision: number;
}

let vault: Vault | null = null;
let auto: AutoBackup | null = null;
let store: WayfarerBackupStore | null = null;
let restoring = false;

// Raw (unwrapped) DB — needed so the CRDT projector writes bypass the notify proxy.
let rawDb: ShippieLocalDb | null = null;
// Identity sync state
let identitySync: IdentitySync | null = null;
let bound: BoundTripDoc | null = null;
let relayUnsub: (() => void) | null = null;

let snap: BackupSnapshot = { enabled: false, phase: 'off', lastSavedAt: null, syncPeers: 0, dataRevision: 0 };
const listeners = new Set<() => void>();

function setSnap(patch: Partial<BackupSnapshot>): void {
  snap = { ...snap, ...patch };
  for (const fn of listeners) fn();
}

function bumpDataRevision(): void {
  setSnap({ dataRevision: snap.dataRevision + 1 });
}

async function startSync(v: Vault): Promise<void> {
  if (!rawDb || typeof indexedDB === 'undefined') return;
  try {
    // Tear down any previous binding
    relayUnsub?.();
    identitySync?.destroy();
    bound?.destroy();
    relayUnsub = null;
    identitySync = null;
    bound = null;

    const { syncRoomId, syncSecret } = await v.syncKeys();
    bound = bindTripDoc({ roomId: syncRoomId, passphrase: syncSecret });
    // Load prior IndexedDB state before seeding/projecting — CRITICAL ordering.
    await bound.whenSynced.catch(() => {});
    identitySync = await createIdentitySync({
      db: rawDb,
      doc: bound.doc,
      onReconciled: () => bumpDataRevision(),
    });
    if (bound.relay) {
      relayUnsub = bound.relay.subscribe((s) => setSnap({ syncPeers: s.peerCount }));
    }
  } catch {
    // Sync is best-effort — must never throw
  }
}

function attach(v: Vault): void {
  auto?.stop();
  vault = v;
  auto = createAutoBackup(v, 'wayfarer', store!, {
    debounceMs: 3500,
    onBackupStart: () => setSnap({ phase: 'saving' }),
    onBackupSettled: (ok) => setSnap(ok ? { phase: 'saved', lastSavedAt: Date.now() } : { phase: 'error' }),
  });
  setSnap({ enabled: true, phase: snap.lastSavedAt ? 'saved' : 'idle' });
  void startSync(v);
}

async function handleLocalWrite(method: string, table: string, args: unknown[]): Promise<void> {
  if (!identitySync) return;
  try {
    if (method === 'delete') {
      identitySync.onLocalDelete(table, args[1] as string);
      return;
    }
    // Resolve id from the second argument (could be a string id or an object with .id)
    const id = typeof args[1] === 'string' ? args[1] : (args[1] as { id?: string } | undefined)?.id;
    if (!id) return;
    const rows = await rawDb!.query<{ id: string }>(table, { where: { id }, limit: 1 });
    const row = rows[0];
    if (row) identitySync.onLocalUpsert(table, row);
  } catch {
    // fire-and-forget safe
  }
}

export const backupController = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot(): BackupSnapshot {
    return snap;
  },

  /** Boot: resume a saved identity (if any), then return the notify-wrapped DB. */
  async init(db: ShippieLocalDb): Promise<ShippieLocalDb> {
    rawDb = db;
    store = new WayfarerBackupStore(db); // raw DB → restore writes don't self-trigger
    try {
      const v = await Vault.resume();
      if (v) {
        attach(v);
        const s = await v.status('wayfarer');
        if (s.backedUp) {
          const t = s.updatedAt ? Date.parse(s.updatedAt) : Date.now();
          setSnap({ phase: 'saved', lastSavedAt: Number.isNaN(t) ? Date.now() : t });
          // Auto-restore if local data is empty (e.g. new device, cleared storage).
          try {
            const trips = await db.query<{ id: string }>(TRIPS_TABLE, { limit: 1 });
            if (trips.length === 0) {
              restoring = true;
              try {
                await v.restoreApp('wayfarer', store);
              } finally {
                restoring = false;
              }
            }
          } catch {
            /* auto-restore is best-effort */
          }
        }
      }
    } catch {
      /* stay off */
    }
    return wrapDbWithBackupNotify(db, () => this.notifyChange(), (method, table, args) => {
      handleLocalWrite(method, table, args).catch(() => {});
    });
  },

  /** Begin turn-on: mint an identity, return the phrase to show once (not yet enabled). */
  async startTurnOn(): Promise<string> {
    const { vault: v, mnemonic } = await Vault.create();
    vault = v;
    return mnemonic;
  },

  /** After the user has saved their phrase: enable + do the first backup. */
  async confirmFirstBackup(): Promise<void> {
    if (!vault || !store) return;
    attach(vault);
    await this.backupNow();
  },

  /** Restore from a phrase on a fresh device. Returns whether a backup existed. */
  async restore(phrase: string): Promise<boolean> {
    const v = await Vault.restore(phrase);
    vault = v;
    restoring = true;
    let ok = false;
    try {
      ok = await v.restoreApp('wayfarer', store!);
    } finally {
      restoring = false;
    }
    attach(v);
    setSnap({ phase: 'saved', lastSavedAt: Date.now() });
    return ok;
  },

  async backupNow(): Promise<void> {
    await auto?.flush();
  },

  notifyChange(): void {
    if (!restoring) auto?.notifyChange();
  },

  recoveryPhrase(): string | null {
    return vault?.recoveryPhrase ?? null;
  },

  /** Mint a one-time device-transfer URL for QR display. */
  async createTransfer(): Promise<string> {
    if (!vault) throw new Error('not signed in');
    const { url } = await vault.createTransfer({ origin: typeof location !== 'undefined' ? location.origin : '' });
    return url;
  },

  async forgetDevice(): Promise<void> {
    auto?.stop();
    auto = null;
    relayUnsub?.();
    relayUnsub = null;
    identitySync?.destroy();
    identitySync = null;
    bound?.destroy();
    bound = null;
    await vault?.forgetDevice().catch(() => {});
    vault = null;
    setSnap({ enabled: false, phase: 'off', lastSavedAt: null, syncPeers: 0 });
  },

  async erase(): Promise<void> {
    auto?.stop();
    auto = null;
    relayUnsub?.();
    relayUnsub = null;
    identitySync?.destroy();
    identitySync = null;
    bound?.destroy();
    bound = null;
    if (vault) {
      try {
        await vault.erase();
      } catch {
        /* ignore */
      }
    }
    vault = null;
    setSnap({ enabled: false, phase: 'off', lastSavedAt: null, syncPeers: 0 });
  },
};
