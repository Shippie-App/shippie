/**
 * Singleton backup controller for showcase-fermentation.
 * Uses the shared createBackupController from @shippie/vault — no reinvented logic.
 */
import { createBackupController } from '@shippie/vault';
import { load } from '../lib/store.ts';
import { FermentationSnapshotStore } from './store.ts';

/** The four hardcoded seed batch ids from src/lib/seed.ts. */
const SEED_IDS = new Set(['loaf1', 'pizza1', 'pickles1', 'ale1']);

/**
 * isEmpty: returns true if the app has no meaningful user data — either there
 * are no batches at all, or every batch is a seed batch. In that case, init()
 * will auto-restore from the vault so a new device gets real data immediately.
 */
function isEmpty(): boolean {
  const batches = load().batches;
  return batches.length === 0 || batches.every((b) => SEED_IDS.has(b.id));
}

export const backupController = createBackupController({
  appSlug: 'fermentation',
  store: new FermentationSnapshotStore(),
  isEmpty,
});
