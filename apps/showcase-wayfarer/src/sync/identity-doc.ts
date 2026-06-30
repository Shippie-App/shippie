/**
 * identity-doc.ts — table-keyed Y.Doc shape for full-identity CRDT sync.
 *
 * Unlike trip-doc.ts (which uses Y.Array per table), identity-doc uses a
 * `doc.getMap<Y.Map<unknown>>(table)` keyed by row `id`. This makes upserts
 * O(1) and avoids the "same-id duplicate" hazard from Y.Array push.
 *
 * Tombstone rule (critical correctness invariant):
 *   Deletions are EXPLICIT tombstones (`__deleted: true` on the row's Y.Map).
 *   A row absent from the local DB is NOT treated as deleted — it may simply
 *   not have synced to this device yet. Inferring a delete from absence would
 *   silently wipe a peer's data. The projector ONLY deletes local rows that
 *   carry an explicit tombstone in the doc.
 */
import * as Y from 'yjs';
import type { LocalDbRecord } from '@shippie/local-runtime-contract';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  PASSPORT_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  SAVES_TABLE,
  EXPENSES_TABLE,
} from '../db/schema.ts';
import { ensureSchema } from '../db/queries.ts';

/**
 * The tables covered by identity sync.
 * MUST equal WayfarerBackupStore.BACKUP_TABLES (see src/backup/store.ts).
 */
export const IDENTITY_TABLES = [
  PASSPORT_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  SAVES_TABLE,
  EXPENSES_TABLE,
] as const;

export type IdentityTable = typeof IDENTITY_TABLES[number];

/** The tombstone flag stored on each row's Y.Map. */
export const TOMBSTONE = '__deleted';

// ---- Mutation helpers ----

/**
 * Insert or update a row in the doc. The row must have a string `id`.
 * Only emits Y updates for keys that actually changed (no-op-safe).
 */
export function upsertRow(
  doc: Y.Doc,
  table: string,
  row: LocalDbRecord & { id: string },
): void {
  const tableMap = doc.getMap<Y.Map<unknown>>(table);
  const existing = tableMap.get(row.id);

  if (!existing) {
    doc.transact(() => {
      const m = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(row)) {
        m.set(k, v);
      }
      m.set(TOMBSTONE, false);
      tableMap.set(row.id, m);
    });
    return;
  }

  // Update in place — only set keys that actually changed to avoid emitting
  // no-op Y updates (which would trigger unnecessary projector reconcile passes).
  doc.transact(() => {
    for (const [k, v] of Object.entries(row)) {
      if (existing.get(k) !== v) existing.set(k, v);
    }
    // Clear tombstone if this row was previously deleted.
    if (existing.get(TOMBSTONE) !== false) existing.set(TOMBSTONE, false);
  });
}

/**
 * Mark a row as deleted via tombstone. Creates a minimal Y.Map if the row is
 * not yet in the doc (so the tombstone propagates even if the row never synced
 * to the remote peer before the delete happened).
 */
export function tombstoneRow(doc: Y.Doc, table: string, id: string): void {
  const tableMap = doc.getMap<Y.Map<unknown>>(table);
  const existing = tableMap.get(id);
  if (existing) {
    existing.set(TOMBSTONE, true);
  } else {
    doc.transact(() => {
      const m = new Y.Map<unknown>();
      m.set('id', id);
      m.set(TOMBSTONE, true);
      tableMap.set(id, m);
    });
  }
}

// ---- Read helpers ----

/**
 * Return all non-tombstoned rows in a table as plain objects.
 * The `__deleted` key is stripped from the result.
 */
export function readTable(doc: Y.Doc, table: string): LocalDbRecord[] {
  const tableMap = doc.getMap<Y.Map<unknown>>(table);
  const out: LocalDbRecord[] = [];
  for (const [, m] of tableMap) {
    if (m.get(TOMBSTONE) === true) continue;
    const row: LocalDbRecord = {};
    for (const [k, v] of m) {
      if (k === TOMBSTONE) continue;
      row[k] = v;
    }
    out.push(row);
  }
  return out;
}

/** Return the ids of all tombstoned rows in a table. */
export function readTombstones(doc: Y.Doc, table: string): string[] {
  const tableMap = doc.getMap<Y.Map<unknown>>(table);
  const ids: string[] = [];
  for (const [id, m] of tableMap) {
    if (m.get(TOMBSTONE) === true) ids.push(id);
  }
  return ids;
}

// ---- Seeding ----

/**
 * Idempotent fill: insert rows from the local DB into the doc, but ONLY for
 * ids not already present. This mirrors initTripDoc's "only fill empty"
 * idempotency pattern.
 *
 * Call this before the first projectIdentityDocToDb so that this device's
 * current rows enter the CRDT doc before the projector's initial reconcile,
 * ensuring the first state-vector export carries our data to peers.
 */
export function seedIdentityDoc(
  doc: Y.Doc,
  rowsByTable: Record<string, LocalDbRecord[]>,
): void {
  for (const table of IDENTITY_TABLES) {
    const rows = rowsByTable[table] ?? [];
    if (rows.length === 0) continue;
    const tableMap = doc.getMap<Y.Map<unknown>>(table);
    doc.transact(() => {
      for (const row of rows) {
        const id = String(row.id ?? '');
        if (!id || tableMap.has(id)) continue; // never clobber already-synced rows
        const m = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(row)) {
          m.set(k, v);
        }
        m.set(TOMBSTONE, false);
        tableMap.set(id, m);
      }
    });
  }
}

/**
 * Read every identity table from the local DB.
 * Ensures schema is created before querying.
 */
export async function readAllTables(
  db: ShippieLocalDb,
  tables: readonly string[] = IDENTITY_TABLES,
): Promise<Record<string, LocalDbRecord[]>> {
  await ensureSchema(db);
  const result: Record<string, LocalDbRecord[]> = {};
  for (const table of tables) {
    result[table] = await db.query(table);
  }
  return result;
}
