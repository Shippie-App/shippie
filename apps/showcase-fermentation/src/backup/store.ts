/**
 * FermentationSnapshotStore — serialises the fermentation localStorage blob to
 * bytes for @shippie/vault backup, and rehydrates from bytes on restore.
 *
 * Implements the SnapshotStore interface from @shippie/local-runtime-contract
 * structurally (duck typing) to avoid adding a direct dep on that package —
 * it is already a transitive dep via @shippie/vault.
 */
import { load, STORAGE_KEY } from '../lib/store.ts';

interface Payload {
  v: 1;
  state: ReturnType<typeof load>;
}

export class FermentationSnapshotStore {
  async snapshot(): Promise<Uint8Array> {
    const payload: Payload = { v: 1, state: load() };
    return new TextEncoder().encode(JSON.stringify(payload));
  }

  async restore(bytes: Uint8Array): Promise<void> {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Payload;
      if (parsed?.v !== 1 || !parsed.state) return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.state));
    } catch {
      // Malformed bytes — leave storage untouched.
    }
  }
}
