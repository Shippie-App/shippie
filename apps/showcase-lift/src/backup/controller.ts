import {
  createBackupController,
  type BackupController,
  type BackupSnapshot,
} from '@shippie/vault';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { LiftBackupStore } from './store.ts';
import { WORKOUTS_TABLE } from '../db/schema.ts';
import { emitVaultBackupStatus } from '../lib/intent-bus.ts';

let inner: BackupController | null = null;
let snap: BackupSnapshot = { enabled: false, phase: 'off', lastSavedAt: null };
const listeners = new Set<() => void>();

function publish(next: BackupSnapshot): void {
  snap = next;
  emitVaultBackupStatus({
    enabled: snap.enabled,
    phase: snap.phase,
    observedAt: new Date().toISOString(),
  });
  for (const fn of listeners) fn();
}

function requireController(): BackupController {
  if (!inner) throw new Error('backup controller not initialised');
  return inner;
}

export const backupController = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  getSnapshot(): BackupSnapshot {
    return snap;
  },

  async init(db: ShippieLocalDb): Promise<void> {
    const store = new LiftBackupStore(db);
    inner = createBackupController({
      appSlug: 'lift',
      store,
      debounceMs: 3500,
      onSnapshotChange: publish,
      isEmpty: async () => {
        const rows = await db.query<{ id: string }>(WORKOUTS_TABLE, { limit: 1 });
        return rows.length === 0;
      },
    });
    await inner.init();
    publish(inner.getSnapshot());
  },

  async startTurnOn(): Promise<string> {
    return requireController().startTurnOn();
  },

  async confirmFirstBackup(): Promise<void> {
    await requireController().confirmFirstBackup();
  },

  async restore(phrase: string): Promise<boolean> {
    return requireController().restore(phrase);
  },

  async backupNow(): Promise<void> {
    await requireController().backupNow();
  },

  notifyChange(): void {
    inner?.notifyChange();
  },

  recoveryPhrase(): string | null {
    return inner?.recoveryPhrase() ?? null;
  },

  async createTransfer(): Promise<string> {
    return requireController().createTransfer();
  },

  async status(): Promise<{ backedUp: boolean; updatedAt?: string }> {
    return inner?.status() ?? { backedUp: false };
  },

  async forgetDevice(): Promise<void> {
    await requireController().forgetDevice();
  },

  async erase(): Promise<void> {
    await requireController().erase();
  },
};
