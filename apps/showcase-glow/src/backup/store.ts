/**
 * Glow — full export / restore of the local DB (data ownership).
 *
 * Exports every record across all nine tables in a readable, portable JSON
 * shape (no lock-in), and restores a full export. Progress-photo BLOBS live in
 * Shippie local files, not here — this snapshot carries their metadata only,
 * which keeps backups small and avoids ever bundling a face photo into a file
 * the user might share. The encrypted backup envelope is built in controller.ts.
 */
import type { LocalDbRecord, ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  CHECKINS_TABLE,
  DERM_EXPORTS_TABLE,
  GOALS_TABLE,
  PREFS_TABLE,
  PRODUCTS_TABLE,
  PROGRESS_PHOTOS_TABLE,
  ROUTINE_STEPS_TABLE,
  SCAN_RESULTS_TABLE,
  SKIN_PROFILE_TABLE,
} from '../db/schema.ts';
import { ensureSchema } from '../db/queries.ts';

export const EXPORT_TABLES = [
  SKIN_PROFILE_TABLE,
  GOALS_TABLE,
  PRODUCTS_TABLE,
  ROUTINE_STEPS_TABLE,
  SCAN_RESULTS_TABLE,
  CHECKINS_TABLE,
  PROGRESS_PHOTOS_TABLE,
  DERM_EXPORTS_TABLE,
  PREFS_TABLE,
] as const;

export interface GlowExport {
  app: 'glow';
  schema: 'glow.v1';
  exported_at: string;
  tables: Record<string, LocalDbRecord[]>;
}

export async function exportAll(db: ShippieLocalDb, exportedAtIso: string): Promise<GlowExport> {
  await ensureSchema(db);
  const tables: Record<string, LocalDbRecord[]> = {};
  for (const table of EXPORT_TABLES) {
    tables[table] = await db.query<LocalDbRecord>(table);
  }
  return { app: 'glow', schema: 'glow.v1', exported_at: exportedAtIso, tables };
}

export async function importAll(
  db: ShippieLocalDb,
  data: GlowExport,
): Promise<{ ok: boolean; error?: string }> {
  if (data.app !== 'glow') return { ok: false, error: 'Not a Glow export.' };
  await ensureSchema(db);
  for (const table of EXPORT_TABLES) {
    const existing = await db.query<{ id?: string }>(table);
    for (const row of existing) if (row.id) await db.delete(table, row.id);
    const rows = data.tables[table] ?? [];
    for (const row of rows) if (row.id) await db.insert(table, row);
  }
  return { ok: true };
}

/** Delete every record across all tables. Irreversible. */
export async function deleteAllData(db: ShippieLocalDb): Promise<void> {
  await ensureSchema(db);
  for (const table of EXPORT_TABLES) {
    const rows = await db.query<{ id?: string }>(table);
    for (const row of rows) if (row.id) await db.delete(table, row.id);
  }
}
