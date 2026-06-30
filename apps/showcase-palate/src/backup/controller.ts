/**
 * App-wide backup controller for palate. (singleton).
 * Uses the shared createBackupController from @shippie/vault — no vault logic
 * is reimplemented here.
 */
import { createBackupController } from '@shippie/vault';
import { load } from '../lib/store.ts';
import { PalateSnapshotStore } from './store.ts';

/**
 * "User has created nothing" predicate — returns true when the device looks
 * like it was just installed (only seeded defaults, no real user data).
 * formulas and cooks are always seeded with at least 1 item, so we check for
 * the absence of any bakes, ferments, cookRuns, and that there is still only
 * the single default formula (not multiple the user has created).
 */
function palateIsEmpty(): boolean {
  const s = load();
  return (
    s.bakes.length === 0 &&
    s.ferments.length === 0 &&
    s.cookRuns.length === 0 &&
    s.formulas.length <= 1
  );
}

export const backupController = createBackupController({
  appSlug: 'palate',
  store: new PalateSnapshotStore(),
  isEmpty: palateIsEmpty,
});
