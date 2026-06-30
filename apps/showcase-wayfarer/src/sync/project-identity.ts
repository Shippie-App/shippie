/**
 * project-identity.ts — reconcile a full-identity Y.Doc into the local DB.
 *
 * The identity projector is the SINGLE DB WRITER during identity sync:
 * component handlers call `onLocalUpsert`/`onLocalDelete` on the
 * IdentitySync facade, which writes to the doc; the projector then writes
 * the doc state back into the local DB. This avoids double-writes and the
 * "applying" flag prevents echo loops.
 *
 * Mirrors the serialised-reconcile pattern in project.ts exactly:
 *  - `running` / `queued` flags coalesce concurrent update notifications
 *    into at-most one follow-up pass.
 *  - Triggered on `doc.on('update')` and once immediately on construction.
 *  - `onReconciled` is called AFTER the do/while loop completes (outside it),
 *    matching project.ts behaviour.
 */
import * as Y from 'yjs';
import type { ShippieLocalDb, LocalDbRecord } from '@shippie/local-runtime-contract';
import { ensureSchema } from '../db/queries.ts';
import { IDENTITY_TABLES, readTable, readTombstones } from './identity-doc.ts';
import {
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  EXPENSES_TABLE,
} from '../db/schema.ts';
import { activeSharedTripIds } from './active-trips.ts';

export interface ProjectIdentityOptions {
  /** Called after each full reconcile pass completes — UI refresh hook. */
  onReconciled?: () => void;
  /**
   * Called with `true` when a reconcile pass starts and `false` when it ends.
   * Used by IdentitySync to gate the echo-suppression flag.
   */
  onApplying?: (applying: boolean) => void;
}

/**
 * Wire the identity doc → local DB projection.
 * Returns an unsubscribe function that stops listening for doc updates.
 */
export function projectIdentityDocToDb(
  db: ShippieLocalDb,
  doc: Y.Doc,
  options: ProjectIdentityOptions = {},
): () => void {
  let running = false;
  let queued = false;

  /**
   * Returns true if a doc row (or tombstone) for the given table should be
   * skipped during this reconcile pass because the row belongs to a trip that
   * currently has an active per-trip shared-doc binding.
   *
   * While a trip is actively shared+open, `projectDocToDb` (the trip-doc
   * projector) is the single DB writer for that trip's rows. Allowing the
   * identity-sync projector to also write those rows risks reverting changes
   * that arrived via the per-trip relay on its next reconcile.
   *
   * `PASSPORT_TABLE` and `SAVES_TABLE` are not trip-scoped — they are never
   * skipped. `TRIPS_TABLE` rows are skipped by `id`; all other trip-scoped
   * tables are skipped by `trip_id`.
   */
  function shouldSkip(table: string, row: LocalDbRecord): boolean {
    const active = activeSharedTripIds();
    if (active.size === 0) return false;

    if (table === TRIPS_TABLE) {
      const id = String(row.id ?? '');
      return active.has(id);
    }

    if (
      table === TRIP_CITIES_TABLE ||
      table === TRIP_DAYS_TABLE ||
      table === ITINERARY_ITEMS_TABLE ||
      table === EXPENSES_TABLE
    ) {
      const tripId = String((row as LocalDbRecord & { trip_id?: unknown }).trip_id ?? '');
      return tripId !== '' && active.has(tripId);
    }

    // PASSPORT_TABLE, SAVES_TABLE — not trip-scoped, always sync.
    return false;
  }

  async function reconcileOnce(): Promise<void> {
    await ensureSchema(db);
    options.onApplying?.(true);
    try {
      for (const table of IDENTITY_TABLES) {
        const docRows = readTable(doc, table);
        const tombs = readTombstones(doc, table);

        const local = await db.query<LocalDbRecord & { id: string }>(table);
        const localIds = new Set(local.map((r) => r.id));

        // Upsert / insert rows present (non-tombstoned) in the doc.
        for (const docRow of docRows) {
          const id = String(docRow.id ?? '');
          if (!id) continue;
          // Defer to the trip-doc projector when this row belongs to an
          // actively-shared trip.
          if (shouldSkip(table, docRow)) continue;
          if (localIds.has(id)) {
            await db.update(table, id, docRow);
          } else {
            await db.insert(table, docRow);
          }
        }

        // Delete rows that carry an explicit tombstone AND exist locally.
        // DO NOT delete local rows that are merely absent from the doc —
        // absence means "not yet synced", not "deleted".
        // Also DO NOT delete rows that belong to an actively-shared trip —
        // the trip-doc projector owns those.
        for (const tombId of tombs) {
          if (!localIds.has(tombId)) continue;
          // Build a minimal stub row for the skip check (only id/trip_id needed).
          const localRow = local.find((r) => r.id === tombId);
          if (localRow && shouldSkip(table, localRow)) continue;
          await db.delete(table, tombId);
        }
      }
    } finally {
      options.onApplying?.(false);
    }
  }

  /** Serialise reconcile passes — coalesce concurrent updates. */
  async function reconcile(): Promise<void> {
    if (running) { queued = true; return; }
    running = true;
    try {
      do {
        queued = false;
        await reconcileOnce();
      } while (queued);
      // onReconciled fires AFTER the do/while loop, outside it — mirrors project.ts.
      options.onReconciled?.();
    } finally {
      running = false;
    }
  }

  const handler = (): void => {
    reconcile().catch(console.error);
  };

  doc.on('update', handler);

  // Run once immediately so the current doc state is projected.
  reconcile().catch(console.error);

  return () => {
    doc.off('update', handler);
  };
}
