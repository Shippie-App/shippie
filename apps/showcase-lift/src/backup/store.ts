import type { LocalDbRecord, ShippieLocalDb, SnapshotStore } from '@shippie/local-runtime-contract';
import { ensureSchema } from '../db/queries.ts';
import {
  EXERCISES_TABLE,
  LINEAGES_TABLE,
  PLATE_INVENTORIES_TABLE,
  PROGRAMS_TABLE,
  PROGRAM_SESSIONS_TABLE,
  PROGRAM_WEEKS_TABLE,
  PRS_TABLE,
  READINESS_LOG_TABLE,
  SESSION_METRICS_TABLE,
  SESSION_SEGMENTS_TABLE,
  SETS_TABLE,
  STEPS_TABLE,
  TEMPLATES_TABLE,
  TEMPLATE_STEPS_TABLE,
  VARIANTS_TABLE,
  WORKOUTS_TABLE,
} from '../db/schema.ts';

const LOCAL_STORAGE_KEYS = [
  'shippie:lift:profile',
  'shippie:lift:onboarded',
  'shippie:lift:theme',
  'shippie:lift:default-unit',
  'shippie:lift:ai-coaching',
  'shippie:lift:readiness',
];

const BACKUP_TABLES = [
  LINEAGES_TABLE,
  VARIANTS_TABLE,
  EXERCISES_TABLE,
  WORKOUTS_TABLE,
  STEPS_TABLE,
  SETS_TABLE,
  TEMPLATES_TABLE,
  TEMPLATE_STEPS_TABLE,
  PRS_TABLE,
  PLATE_INVENTORIES_TABLE,
  PROGRAMS_TABLE,
  PROGRAM_WEEKS_TABLE,
  PROGRAM_SESSIONS_TABLE,
  SESSION_SEGMENTS_TABLE,
  SESSION_METRICS_TABLE,
  READINESS_LOG_TABLE,
];

interface LiftSnapshot {
  v: 1;
  tables: Record<string, LocalDbRecord[]>;
  local: Record<string, string>;
}

export class LiftBackupStore implements SnapshotStore {
  constructor(private db: ShippieLocalDb) {}

  async snapshot(): Promise<Uint8Array> {
    await ensureSchema(this.db);
    const tables: Record<string, LocalDbRecord[]> = {};
    for (const table of BACKUP_TABLES) {
      tables[table] = await this.db.query(table);
    }
    const local: Record<string, string> = {};
    if (typeof localStorage !== 'undefined') {
      for (const key of LOCAL_STORAGE_KEYS) {
        const value = localStorage.getItem(key);
        if (value !== null) local[key] = value;
      }
    }
    const payload: LiftSnapshot = { v: 1, tables, local };
    return new TextEncoder().encode(JSON.stringify(payload));
  }

  async restore(bytes: Uint8Array): Promise<void> {
    await ensureSchema(this.db);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as LiftSnapshot;
    if (parsed.v !== 1 || !parsed.tables) {
      throw new Error('Unrecognised lift snapshot format');
    }
    for (const table of BACKUP_TABLES) {
      const existing = await this.db.query<LocalDbRecord & { id: string }>(table);
      for (const row of existing) await this.db.delete(table, row.id);
      for (const row of parsed.tables[table] ?? []) await this.db.insert(table, row);
    }
    if (typeof localStorage !== 'undefined') {
      for (const key of LOCAL_STORAGE_KEYS) localStorage.removeItem(key);
      for (const [key, value] of Object.entries(parsed.local ?? {})) {
        localStorage.setItem(key, value);
      }
    }
  }
}
