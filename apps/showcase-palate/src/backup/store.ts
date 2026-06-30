/**
 * PalateSnapshotStore — serialises the full palate. localStorage state to
 * bytes for @shippie/vault backup. Handles the main kitchen blob AND all
 * separate bake-photo keys so no photos are lost on a restore.
 *
 * As of PalateState v2, `state` also covers:
 *   recipes, recipeVersions, cookNotes, mealPlans, tasteProfile
 * Restoring a v1 snapshot (missing those fields) is safe — load() migrates
 * the v1 blob and initialises the new fields from defaultState().
 */
import { load } from '../lib/store.ts';
import type { PalateState } from '../lib/types.ts';

const STORAGE_KEY = 'shippie.palate.kitchen.v1';
const PHOTO_KEY_PREFIX = 'shippie.palate.bake-photo.';

interface PalateSnapshot {
  v: 1;
  /**
   * Full PalateState blob — includes both legacy kitchen fields and
   * v2 recipe studio fields (recipes, recipeVersions, cookNotes,
   * mealPlans, tasteProfile). Old snapshots missing these fields are
   * tolerated: load() fills in defaults via the v1→v2 migration.
   */
  state: PalateState;
  photos: Record<string, string>; // bakeId → dataURL
}

/** Structurally satisfies SnapshotStore from @shippie/local-runtime-contract. */
export class PalateSnapshotStore {
  async snapshot(): Promise<Uint8Array> {
    // Main state blob
    const state = load();

    // Collect all bake-photo keys
    const photos: Record<string, string> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(PHOTO_KEY_PREFIX)) {
          const bakeId = key.slice(PHOTO_KEY_PREFIX.length);
          const dataUrl = localStorage.getItem(key);
          if (dataUrl) photos[bakeId] = dataUrl;
        }
      }
    } catch {
      // Quota / security errors reading photo keys — proceed with whatever we got
    }

    const payload: PalateSnapshot = { v: 1, state, photos };
    return new TextEncoder().encode(JSON.stringify(payload));
  }

  async restore(bytes: Uint8Array): Promise<void> {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<PalateSnapshot>;

    // Restore main state. If this is an old (v1) snapshot, state.version === 1
    // and the new v2 fields (recipes, recipeVersions, cookNotes, mealPlans,
    // tasteProfile) will be absent. That is fine: the next call to load()
    // detects version:1, migrates in-place, and initialises the missing fields
    // from defaultState() — no data is lost.
    if (parsed.state) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.state));
    }

    // Restore photos directly — do NOT call saveBakePhoto() because it prunes
    // to a MAX_BAKE_PHOTOS limit and would silently drop photos during restore.
    if (parsed.photos) {
      for (const [bakeId, dataUrl] of Object.entries(parsed.photos)) {
        try {
          localStorage.setItem(`${PHOTO_KEY_PREFIX}${bakeId}`, dataUrl);
        } catch {
          // QuotaExceededError on a single photo — skip it rather than aborting
        }
      }
    }
  }
}
