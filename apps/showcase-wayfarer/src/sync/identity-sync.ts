/**
 * identity-sync.ts — high-level facade for full-identity CRDT sync.
 *
 * Wires together:
 *  1. `seedIdentityDoc` — this device's current rows into the doc before
 *     projection, so the first state-vector export carries our data to peers.
 *  2. `projectIdentityDocToDb` — reconcile doc → local DB on every update.
 *  3. Echo suppression — writes that originate from the projector itself are
 *     ignored in `onLocalUpsert`/`onLocalDelete` (the `applying` flag).
 *
 * The `db` passed here MUST be the RAW local DB (not a notify-wrapped proxy).
 * The projector writes through it directly; if a proxy were used, projector
 * writes would re-enter the doc and create infinite update loops.
 *
 * Usage:
 *   const sync = await createIdentitySync({ db, doc, onReconciled });
 *   // When the UI inserts a row locally:
 *   sync.onLocalUpsert(TRIPS_TABLE, newTripRow);
 *   // When the UI deletes a row locally:
 *   sync.onLocalDelete(TRIPS_TABLE, deletedId);
 *   // On teardown:
 *   sync.destroy();
 */
import * as Y from 'yjs';
import type { ShippieLocalDb, LocalDbRecord } from '@shippie/local-runtime-contract';
import { seedIdentityDoc, readAllTables, upsertRow, tombstoneRow } from './identity-doc.ts';
import { projectIdentityDocToDb } from './project-identity.ts';

export interface IdentitySync {
  /**
   * Call this whenever the local UI upserts a row directly into the local DB.
   * If the change originated from the projector (echo guard), it is ignored.
   */
  onLocalUpsert(table: string, row: LocalDbRecord & { id: string }): void;

  /**
   * Call this whenever the local UI deletes a row from the local DB.
   * If the change originated from the projector (echo guard), it is ignored.
   */
  onLocalDelete(table: string, id: string): void;

  /** Stop projecting and tear down all listeners. */
  destroy(): void;
}

/**
 * Create a running IdentitySync.
 *
 * @param args.db - Raw (unwrapped) local DB.
 * @param args.doc - The shared Y.Doc for this identity (one per recovery phrase).
 * @param args.onReconciled - Optional callback after each reconcile pass.
 */
export async function createIdentitySync(args: {
  db: ShippieLocalDb;
  doc: Y.Doc;
  onReconciled?: () => void;
}): Promise<IdentitySync> {
  const { db, doc, onReconciled } = args;

  // Echo-suppression flag: true while the projector is writing to local DB.
  // Mutations that originate from the projector must NOT be re-fed into the doc.
  let applying = false;

  // 1. Seed the doc with this device's current rows BEFORE projection.
  //    This ensures our data enters the doc before the first state-vector
  //    export so peers receive it on initial exchange.
  const allRows = await readAllTables(db);
  seedIdentityDoc(doc, allRows);

  // 2. Wire the projector. The onApplying callback gates the echo flag.
  const unproject = projectIdentityDocToDb(db, doc, {
    onReconciled,
    onApplying: (a) => { applying = a; },
  });

  return {
    onLocalUpsert(table: string, row: LocalDbRecord & { id: string }): void {
      if (applying) return; // originated from projector — skip echo
      upsertRow(doc, table, row);
    },

    onLocalDelete(table: string, id: string): void {
      if (applying) return; // originated from projector — skip echo
      tombstoneRow(doc, table, id);
    },

    destroy(): void {
      unproject();
    },
  };
}
