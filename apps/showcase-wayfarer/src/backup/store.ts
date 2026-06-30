import type { ShippieLocalDb, LocalDbRecord, SnapshotStore } from '@shippie/local-runtime-contract';
import { ensureSchema } from '../db/queries.ts';
import {
  PASSPORT_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  SAVES_TABLE,
  EXPENSES_TABLE,
} from '../db/schema.ts';

/**
 * The irreplaceable wayfarer tables. `cities` (cached AI guides, ~3KB each) are
 * deliberately EXCLUDED — they regenerate on demand, so the backup stays a few
 * KB of the user's actual plans.
 */
const BACKUP_TABLES = [
  PASSPORT_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  SAVES_TABLE,
  EXPENSES_TABLE,
];

interface Snapshot {
  v: 1;
  tables: Record<string, LocalDbRecord[]>;
}

/** A SnapshotStore over the wayfarer local DB, for @shippie/vault backup. */
export class WayfarerBackupStore implements SnapshotStore {
  constructor(private db: ShippieLocalDb) {}

  async snapshot(): Promise<Uint8Array> {
    await ensureSchema(this.db);
    const tables: Record<string, LocalDbRecord[]> = {};
    for (const table of BACKUP_TABLES) {
      tables[table] = await this.db.query(table);
    }
    const payload: Snapshot = { v: 1, tables };
    return new TextEncoder().encode(JSON.stringify(payload));
  }

  async restore(bytes: Uint8Array): Promise<void> {
    await ensureSchema(this.db);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Snapshot;
    for (const table of BACKUP_TABLES) {
      const rows = parsed.tables?.[table] ?? [];
      // Replace: clear existing rows, then insert the backup's. (On a fresh
      // device the table is already empty.)
      const existing = await this.db.query<LocalDbRecord & { id: string }>(table);
      for (const row of existing) await this.db.delete(table, row.id);
      for (const row of rows) await this.db.insert(table, row);
    }
  }
}
