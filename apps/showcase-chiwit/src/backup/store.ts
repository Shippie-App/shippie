/**
 * ChiwitSnapshotStore — SnapshotStore adapter for @shippie/vault backup.
 *
 * Serialises the entire ChiwitState (days, letters, journal, etc.) to a JSON
 * byte array and rehydrates it by writing back to the localStorage key. This
 * replaces the old passphrase-based BackupableStore in ../backup-store.ts.
 */
import { loadState, saveState, STORAGE_KEY } from '../lib/store.ts';
import type { ChiwitState } from '../lib/store.ts';

interface ChiwitSnapshot {
  v: 1;
  state: ChiwitState;
}

export class ChiwitSnapshotStore {
  async snapshot(): Promise<Uint8Array> {
    const state = loadState();
    const payload: ChiwitSnapshot = { v: 1, state };
    return new TextEncoder().encode(JSON.stringify(payload));
  }

  async restore(bytes: Uint8Array): Promise<void> {
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text) as ChiwitSnapshot;
    if (parsed.v !== 1 || !parsed.state) {
      throw new Error('Unrecognised chiwit snapshot format');
    }
    // Write directly to localStorage so the in-memory React state is refreshed
    // on reload (App.tsx calls window.location.reload() after explicit restore).
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.state));
    } else {
      saveState(parsed.state);
    }
  }
}
