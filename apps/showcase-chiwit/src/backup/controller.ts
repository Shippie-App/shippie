/**
 * App-wide singleton backup controller for chiwit.
 * Delegates all vault logic to the shared createBackupController factory.
 */
import { createBackupController } from '@shippie/vault';
import { ChiwitSnapshotStore } from './store.ts';
import { loadState } from '../lib/store.ts';

function isEmpty(): boolean {
  const s = loadState();
  return Object.keys(s.days ?? {}).length === 0 && (s.letters?.length ?? 0) === 0;
}

export const backupController = createBackupController({
  appSlug: 'chiwit',
  store: new ChiwitSnapshotStore(),
  isEmpty,
});
