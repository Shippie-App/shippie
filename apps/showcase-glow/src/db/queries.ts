/**
 * Query helpers for the Glow local DB.
 *
 * Conventions:
 *   - Dates are ISO yyyy-MM-dd strings (no timezone surprises).
 *   - skin_profile + prefs are singletons (id='singleton').
 *   - JSON-array columns (concerns_json, actives_json, …) are encoded/decoded
 *     at this boundary so the rest of the app works with real arrays.
 */
import type { LocalDbRecord, ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  CHECKINS_TABLE,
  DERM_EXPORTS_TABLE,
  GOALS_TABLE,
  PREFS_SINGLETON_ID,
  PREFS_TABLE,
  PRODUCTS_TABLE,
  PROFILE_SINGLETON_ID,
  PROGRESS_PHOTOS_TABLE,
  ROUTINE_STEPS_TABLE,
  SCAN_RESULTS_TABLE,
  SKIN_PROFILE_TABLE,
  checkinsSchema,
  dermExportsSchema,
  goalsSchema,
  prefsSchema,
  productsSchema,
  progressPhotosSchema,
  routineStepsSchema,
  scanResultsSchema,
  skinProfileSchema,
  type AvoidItem,
  type Checkin,
  type Concern,
  type DermExport,
  type Goal,
  type GoalKey,
  type Prefs,
  type PrefsView,
  type Product,
  type ProgressPhoto,
  type RoutineStep,
  type ScanResult,
  type SkinProfile,
  type SkinProfileView,
  type SkinType,
  type TimeOfDay,
} from './schema.ts';

type RowOf<T> = T & LocalDbRecord;
const asRow = <T>(value: T): RowOf<T> => value as RowOf<T>;

const initCache = new WeakMap<ShippieLocalDb, Promise<void>>();

export async function ensureSchema(db: ShippieLocalDb): Promise<void> {
  let pending = initCache.get(db);
  if (!pending) {
    pending = (async () => {
      await db.create(SKIN_PROFILE_TABLE, skinProfileSchema);
      await db.create(GOALS_TABLE, goalsSchema);
      await db.create(PRODUCTS_TABLE, productsSchema);
      await db.create(ROUTINE_STEPS_TABLE, routineStepsSchema);
      await db.create(SCAN_RESULTS_TABLE, scanResultsSchema);
      await db.create(CHECKINS_TABLE, checkinsSchema);
      await db.create(PROGRESS_PHOTOS_TABLE, progressPhotosSchema);
      await db.create(DERM_EXPORTS_TABLE, dermExportsSchema);
      await db.create(PREFS_TABLE, prefsSchema);
    })();
    initCache.set(db, pending);
  }
  await pending;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function parseJsonArray<T = string>(value: string | null | undefined): T[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

// ── Profile (singleton) ──────────────────────────────────────────────────────
export async function getProfile(db: ShippieLocalDb): Promise<SkinProfileView> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<SkinProfile>>(SKIN_PROFILE_TABLE, {
    where: { id: PROFILE_SINGLETON_ID },
    limit: 1,
  });
  const row = rows[0];
  return {
    skinType: (row?.skin_type as SkinType | undefined) ?? null,
    concerns: parseJsonArray<Concern>(row?.concerns_json),
    sensitivityNotes: row?.sensitivity_notes ?? '',
  };
}

export async function saveProfile(db: ShippieLocalDb, view: SkinProfileView): Promise<void> {
  await ensureSchema(db);
  const existing = await db.query<RowOf<SkinProfile>>(SKIN_PROFILE_TABLE, {
    where: { id: PROFILE_SINGLETON_ID },
    limit: 1,
  });
  const patch = {
    skin_type: view.skinType,
    concerns_json: JSON.stringify(view.concerns),
    sensitivity_notes: view.sensitivityNotes,
  };
  if (existing[0]) {
    await db.update(SKIN_PROFILE_TABLE, PROFILE_SINGLETON_ID, patch);
  } else {
    await db.insert(
      SKIN_PROFILE_TABLE,
      asRow<SkinProfile>({
        id: PROFILE_SINGLETON_ID,
        ...patch,
        onboarded_at: nowIso(),
        created_at: nowIso(),
      }),
    );
  }
}

// ── Goals ────────────────────────────────────────────────────────────────────
export async function getGoals(db: ShippieLocalDb): Promise<GoalKey[]> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<Goal>>(GOALS_TABLE, { orderBy: { rank: 'asc' } });
  return rows.map((r) => r.key as GoalKey);
}

/** Replace the whole goal set, preserving the given order as rank. */
export async function setGoals(db: ShippieLocalDb, goals: GoalKey[]): Promise<void> {
  await ensureSchema(db);
  const existing = await db.query<RowOf<Goal>>(GOALS_TABLE);
  for (const row of existing) await db.delete(GOALS_TABLE, row.id);
  for (let i = 0; i < goals.length; i++) {
    await db.insert(
      GOALS_TABLE,
      asRow<Goal>({ id: newId(), key: goals[i]!, rank: i, created_at: nowIso() }),
    );
  }
}

// ── Products / shelf ─────────────────────────────────────────────────────────
export async function listProducts(
  db: ShippieLocalDb,
  opts: { includeArchived?: boolean } = {},
): Promise<Product[]> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<Product>>(PRODUCTS_TABLE, { orderBy: { created_at: 'desc' } });
  if (opts.includeArchived) return rows;
  return rows.filter((r) => r.status !== 'archived');
}

export async function getProduct(db: ShippieLocalDb, id: string): Promise<Product | null> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<Product>>(PRODUCTS_TABLE, { where: { id }, limit: 1 });
  return rows[0] ?? null;
}

export interface ProductInput {
  name: string;
  brand?: string;
  category?: Product['category'];
  ingredients?: string[];
  actives?: string[];
  concerns?: string[];
  opened_at?: string;
  expiry_months?: number;
  status?: Product['status'];
  efficacy?: Product['efficacy'];
  retired_reason?: string;
  notes?: string;
}

export async function addProduct(db: ShippieLocalDb, input: ProductInput): Promise<string> {
  await ensureSchema(db);
  const id = newId();
  await db.insert(
    PRODUCTS_TABLE,
    asRow<Product>({
      id,
      name: input.name,
      brand: input.brand ?? null,
      category: input.category ?? null,
      ingredients_json: JSON.stringify(input.ingredients ?? []),
      actives_json: JSON.stringify(input.actives ?? []),
      concerns_json: JSON.stringify(input.concerns ?? []),
      opened_at: input.opened_at ?? null,
      expiry_months: input.expiry_months ?? null,
      status: input.status ?? 'active',
      efficacy: input.efficacy ?? null,
      retired_reason: input.retired_reason ?? null,
      notes: input.notes ?? null,
      created_at: nowIso(),
    }),
  );
  return id;
}

export async function updateProduct(
  db: ShippieLocalDb,
  id: string,
  input: Partial<ProductInput>,
): Promise<void> {
  await ensureSchema(db);
  const patch: Partial<Product> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.brand !== undefined) patch.brand = input.brand;
  if (input.category !== undefined) patch.category = input.category;
  if (input.ingredients !== undefined) patch.ingredients_json = JSON.stringify(input.ingredients);
  if (input.actives !== undefined) patch.actives_json = JSON.stringify(input.actives);
  if (input.concerns !== undefined) patch.concerns_json = JSON.stringify(input.concerns);
  if (input.opened_at !== undefined) patch.opened_at = input.opened_at;
  if (input.expiry_months !== undefined) patch.expiry_months = input.expiry_months;
  if (input.status !== undefined) patch.status = input.status;
  if (input.efficacy !== undefined) patch.efficacy = input.efficacy;
  if (input.retired_reason !== undefined) patch.retired_reason = input.retired_reason;
  if (input.notes !== undefined) patch.notes = input.notes;
  await db.update(PRODUCTS_TABLE, id, patch);
}

export async function deleteProduct(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  await db.delete(PRODUCTS_TABLE, id);
}

export function productIngredients(p: Product): string[] {
  return parseJsonArray(p.ingredients_json);
}
export function productActives(p: Product): string[] {
  return parseJsonArray(p.actives_json);
}

// ── Routine steps ────────────────────────────────────────────────────────────
export async function listRoutineSteps(
  db: ShippieLocalDb,
  timeOfDay?: TimeOfDay,
): Promise<RoutineStep[]> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<RoutineStep>>(ROUTINE_STEPS_TABLE, {
    orderBy: { sort_order: 'asc' },
  });
  if (!timeOfDay) return rows;
  return rows.filter((r) => r.time_of_day === timeOfDay || r.time_of_day === 'both');
}

export interface RoutineStepInput {
  product_id?: string | null;
  name: string;
  category?: RoutineStep['category'];
  actives?: string[];
  time_of_day: TimeOfDay;
}

export async function addRoutineStep(db: ShippieLocalDb, input: RoutineStepInput): Promise<string> {
  await ensureSchema(db);
  const all = await db.query<RowOf<RoutineStep>>(ROUTINE_STEPS_TABLE);
  const maxOrder = all.reduce((m, r) => Math.max(m, r.sort_order ?? 0), -1);
  const id = newId();
  await db.insert(
    ROUTINE_STEPS_TABLE,
    asRow<RoutineStep>({
      id,
      product_id: input.product_id ?? null,
      name: input.name,
      category: input.category ?? null,
      actives_json: JSON.stringify(input.actives ?? []),
      time_of_day: input.time_of_day,
      sort_order: maxOrder + 1,
      created_at: nowIso(),
    }),
  );
  return id;
}

export async function updateRoutineStep(
  db: ShippieLocalDb,
  id: string,
  input: Partial<RoutineStepInput>,
): Promise<void> {
  await ensureSchema(db);
  const patch: Partial<RoutineStep> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.category !== undefined) patch.category = input.category;
  if (input.actives !== undefined) patch.actives_json = JSON.stringify(input.actives);
  if (input.time_of_day !== undefined) patch.time_of_day = input.time_of_day;
  if (input.product_id !== undefined) patch.product_id = input.product_id;
  await db.update(ROUTINE_STEPS_TABLE, id, patch);
}

export async function deleteRoutineStep(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  await db.delete(ROUTINE_STEPS_TABLE, id);
}

/** Move a step up or down within the full ordered list and persist new orders. */
export async function reorderStep(
  db: ShippieLocalDb,
  id: string,
  direction: 'up' | 'down',
): Promise<void> {
  await ensureSchema(db);
  const rows = (await db.query<RowOf<RoutineStep>>(ROUTINE_STEPS_TABLE, {
    orderBy: { sort_order: 'asc' },
  })) as RoutineStep[];
  const idx = rows.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const swapWith = direction === 'up' ? idx - 1 : idx + 1;
  if (swapWith < 0 || swapWith >= rows.length) return;
  const a = rows[idx]!;
  const b = rows[swapWith]!;
  await db.update(ROUTINE_STEPS_TABLE, a.id, { sort_order: b.sort_order });
  await db.update(ROUTINE_STEPS_TABLE, b.id, { sort_order: a.sort_order });
}

export function stepActives(s: RoutineStep): string[] {
  return parseJsonArray(s.actives_json);
}

// ── Scan results ─────────────────────────────────────────────────────────────
export async function saveScanResult(
  db: ShippieLocalDb,
  input: Omit<ScanResult, 'id' | 'created_at'>,
): Promise<string> {
  await ensureSchema(db);
  const id = newId();
  await db.insert(SCAN_RESULTS_TABLE, asRow<ScanResult>({ id, ...input, created_at: nowIso() }));
  return id;
}

export async function listScans(db: ShippieLocalDb, limit = 20): Promise<ScanResult[]> {
  await ensureSchema(db);
  return db.query<RowOf<ScanResult>>(SCAN_RESULTS_TABLE, {
    orderBy: { created_at: 'desc' },
    limit,
  });
}

// ── Check-ins ────────────────────────────────────────────────────────────────
export interface CheckinInput {
  redness: number;
  texture: number;
  hydration: number;
  breakouts: number;
  sensitivity: number;
  tags?: string[];
  note?: string;
}

export async function listCheckins(db: ShippieLocalDb): Promise<Checkin[]> {
  await ensureSchema(db);
  return db.query<RowOf<Checkin>>(CHECKINS_TABLE, { orderBy: { date: 'asc' } });
}

export async function addCheckin(db: ShippieLocalDb, input: CheckinInput): Promise<string> {
  await ensureSchema(db);
  const existing = await listCheckins(db);
  const week = existing.length + 1;
  const id = newId();
  await db.insert(
    CHECKINS_TABLE,
    asRow<Checkin>({
      id,
      date: isoDate(),
      week,
      redness: input.redness,
      texture: input.texture,
      hydration: input.hydration,
      breakouts: input.breakouts,
      sensitivity: input.sensitivity,
      tags_json: JSON.stringify(input.tags ?? []),
      note: input.note ?? null,
      created_at: nowIso(),
    }),
  );
  return id;
}

export function checkinTags(c: Checkin): string[] {
  return parseJsonArray(c.tags_json);
}

// ── Progress photos ──────────────────────────────────────────────────────────
export async function listPhotos(db: ShippieLocalDb): Promise<ProgressPhoto[]> {
  await ensureSchema(db);
  return db.query<RowOf<ProgressPhoto>>(PROGRESS_PHOTOS_TABLE, { orderBy: { date: 'asc' } });
}

export async function addPhoto(
  db: ShippieLocalDb,
  input: { file_key: string; week?: number; caption?: string },
): Promise<string> {
  await ensureSchema(db);
  const id = newId();
  await db.insert(
    PROGRESS_PHOTOS_TABLE,
    asRow<ProgressPhoto>({
      id,
      date: isoDate(),
      week: input.week ?? null,
      file_key: input.file_key,
      caption: input.caption ?? null,
      created_at: nowIso(),
    }),
  );
  return id;
}

export async function deletePhoto(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  await db.delete(PROGRESS_PHOTOS_TABLE, id);
}

// ── Derm exports ─────────────────────────────────────────────────────────────
export async function recordDermExport(
  db: ShippieLocalDb,
  input: { range_weeks: number; summary: string },
): Promise<string> {
  await ensureSchema(db);
  const id = newId();
  await db.insert(
    DERM_EXPORTS_TABLE,
    asRow<DermExport>({ id, created_at: nowIso(), ...input }),
  );
  return id;
}

// ── Prefs (singleton) ────────────────────────────────────────────────────────
export async function getPrefs(db: ShippieLocalDb): Promise<PrefsView> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<Prefs>>(PREFS_TABLE, {
    where: { id: PREFS_SINGLETON_ID },
    limit: 1,
  });
  const row = rows[0];
  return {
    aiConsent: !!row?.ai_consent,
    onboardingComplete: !!row?.onboarding_complete,
    lastCheckinWeek: row?.last_checkin_week ?? 0,
    avoid: parseSettings(row?.settings_json).avoid ?? [],
  };
}

interface PrefsSettings {
  avoid?: AvoidItem[];
}

function parseSettings(json: string | null | undefined): PrefsSettings {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as PrefsSettings) : {};
  } catch {
    return {};
  }
}

export async function savePrefs(db: ShippieLocalDb, patch: Partial<PrefsView>): Promise<void> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<Prefs>>(PREFS_TABLE, {
    where: { id: PREFS_SINGLETON_ID },
    limit: 1,
  });
  const dbPatch: Partial<Prefs> = {};
  if (patch.aiConsent !== undefined) dbPatch.ai_consent = patch.aiConsent ? 1 : 0;
  if (patch.onboardingComplete !== undefined)
    dbPatch.onboarding_complete = patch.onboardingComplete ? 1 : 0;
  if (patch.lastCheckinWeek !== undefined) dbPatch.last_checkin_week = patch.lastCheckinWeek;
  if (patch.avoid !== undefined) {
    const existing = parseSettings(rows[0]?.settings_json);
    dbPatch.settings_json = JSON.stringify({ ...existing, avoid: patch.avoid });
  }
  if (rows[0]) {
    await db.update(PREFS_TABLE, PREFS_SINGLETON_ID, dbPatch);
  } else {
    await db.insert(
      PREFS_TABLE,
      asRow<Prefs>({
        id: PREFS_SINGLETON_ID,
        ai_consent: 0,
        onboarding_complete: 0,
        last_checkin_week: 0,
        settings_json: null,
        ...dbPatch,
      }),
    );
  }
}
