import type { LocalDbRecord, ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  PASSPORT_TABLE, CITIES_TABLE, SAVES_TABLE, TRIPS_TABLE,
  TRIP_CITIES_TABLE, TRIP_DAYS_TABLE, ITINERARY_ITEMS_TABLE,
  EXPENSES_TABLE, EXCHANGE_RATES_TABLE,
  passportSchema, citiesSchema, savesSchema, tripsSchema,
  tripCitiesSchema, tripDaysSchema, itineraryItemsSchema,
  expensesSchema, exchangeRatesSchema,
  type PassportRow, type CityRow, type SaveRow, type TripRow,
  type TripCityRow, type TripDayRow, type ItineraryItemRow,
  type ExpenseRow, type ExchangeRateRow,
} from './schema.ts';
import { newId } from '../lib/id.ts';

type RowOf<T> = T & LocalDbRecord;
const asRow = <T>(value: T): RowOf<T> => value as RowOf<T>;

const initCache = new WeakMap<ShippieLocalDb, Promise<void>>();

export async function ensureSchema(db: ShippieLocalDb): Promise<void> {
  let pending = initCache.get(db);
  if (!pending) {
    pending = (async () => {
      await db.create(PASSPORT_TABLE, passportSchema);
      await db.create(CITIES_TABLE, citiesSchema);
      await db.create(SAVES_TABLE, savesSchema);
      await db.create(TRIPS_TABLE, tripsSchema);
      await db.create(TRIP_CITIES_TABLE, tripCitiesSchema);
      await db.create(TRIP_DAYS_TABLE, tripDaysSchema);
      await db.create(ITINERARY_ITEMS_TABLE, itineraryItemsSchema);
      await db.create(EXPENSES_TABLE, expensesSchema);
      await db.create(EXCHANGE_RATES_TABLE, exchangeRatesSchema);
    })();
    initCache.set(db, pending);
  }
  await pending;
}

// --- Passport ---

export async function getPassport(db: ShippieLocalDb): Promise<PassportRow | null> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<PassportRow>>(PASSPORT_TABLE, { limit: 1 });
  return rows[0] ?? null;
}

export async function setPassport(db: ShippieLocalDb, data: Omit<PassportRow, 'id' | 'created_at' | 'updated_at'>): Promise<PassportRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const existing = await getPassport(db);
  if (existing) {
    const patch = { ...data, updated_at: now };
    await db.update<RowOf<PassportRow>>(PASSPORT_TABLE, existing.id, asRow(patch));
    return { ...existing, ...patch };
  }
  const row: PassportRow = { id: newId('passport'), ...data, created_at: now, updated_at: now };
  await db.insert(PASSPORT_TABLE, asRow(row));
  return row;
}

/**
 * Read the current passport preferences as a string array.
 * Returns [] when no passport exists or no preferences are set.
 */
export async function getPassportPreferences(db: ShippieLocalDb): Promise<string[]> {
  const passport = await getPassport(db);
  if (!passport?.preferences) return [];
  return passport.preferences.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Persist a new set of preferences to the passport row.
 * Stores as a comma-joined string. Returns the updated passport.
 */
export async function setPassportPreferences(db: ShippieLocalDb, preferences: string[]): Promise<PassportRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const existing = await getPassport(db);
  const prefString = preferences.filter(Boolean).join(',');
  if (existing) {
    const patch = { preferences: prefString, updated_at: now };
    await db.update<RowOf<PassportRow>>(PASSPORT_TABLE, existing.id, asRow(patch));
    return { ...existing, ...patch };
  }
  // No passport yet — create a minimal one (nationality will be set later)
  const row: PassportRow = {
    id: newId('passport'),
    nationality_code: '',
    nationality_name: '',
    flag: '',
    home_currency: null,
    preferences: prefString,
    created_at: now,
    updated_at: now,
  };
  await db.insert(PASSPORT_TABLE, asRow(row));
  return row;
}

// --- Cities ---

export async function listCities(db: ShippieLocalDb): Promise<CityRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<CityRow>>(CITIES_TABLE, { orderBy: { name: 'asc' } });
}

export async function getCity(db: ShippieLocalDb, id: string): Promise<CityRow | null> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<CityRow>>(CITIES_TABLE, { where: { id }, limit: 1 });
  return rows[0] ?? null;
}

export async function upsertCity(db: ShippieLocalDb, data: Omit<CityRow, 'id' | 'updated_at'> & { id?: string }): Promise<CityRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const existing = data.id ? await getCity(db, data.id) : null;
  if (existing) {
    const patch = { ...data, updated_at: now };
    await db.update<RowOf<CityRow>>(CITIES_TABLE, existing.id, asRow(patch));
    return { ...existing, ...patch };
  }
  // `id` MUST come after `...data`: callers pass `{ id: undefined, ... }` for a
  // new row, and spreading that would otherwise overwrite a fresh id back to
  // undefined — leaving the generated city un-navigable.
  const row: CityRow = { ...data, id: data.id ?? newId('city'), updated_at: now };
  await db.insert(CITIES_TABLE, asRow(row));
  return row;
}

// --- Saves ---

export async function listSaves(db: ShippieLocalDb, opts: { city_id?: string; city_name?: string; category?: string } = {}): Promise<SaveRow[]> {
  await ensureSchema(db);
  const where: Record<string, unknown> = {};
  if (opts.city_id) where.city_id = opts.city_id;
  if (opts.city_name) where.city_name = opts.city_name;
  if (opts.category) where.category = opts.category;
  return db.query<RowOf<SaveRow>>(SAVES_TABLE, { where: Object.keys(where).length ? where : undefined, orderBy: { saved_at: 'desc' } });
}

export async function addSave(db: ShippieLocalDb, data: Omit<SaveRow, 'id' | 'saved_at' | 'updated_at'>): Promise<SaveRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const row: SaveRow = { id: newId('save'), ...data, saved_at: now, updated_at: now };
  await db.insert(SAVES_TABLE, asRow(row));
  return row;
}

export async function removeSave(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  await db.delete(SAVES_TABLE, id);
}

export async function setSaveTrip(db: ShippieLocalDb, saveId: string, tripId: string | null): Promise<void> {
  await ensureSchema(db);
  await db.update<RowOf<SaveRow>>(SAVES_TABLE, saveId, asRow({ in_trip_id: tripId, updated_at: new Date().toISOString() }));
}

// --- Trips ---

export async function listTrips(db: ShippieLocalDb): Promise<TripRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<TripRow>>(TRIPS_TABLE, { orderBy: { created_at: 'desc' } });
}

export async function getTrip(db: ShippieLocalDb, id: string): Promise<TripRow | null> {
  await ensureSchema(db);
  const rows = await db.query<RowOf<TripRow>>(TRIPS_TABLE, { where: { id }, limit: 1 });
  return rows[0] ?? null;
}

export async function createTrip(db: ShippieLocalDb, data: Omit<TripRow, 'id' | 'created_at' | 'updated_at'>): Promise<TripRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const row: TripRow = { id: newId('trip'), ...data, created_at: now, updated_at: now };
  await db.insert(TRIPS_TABLE, asRow(row));
  return row;
}

export async function setTripShareCode(db: ShippieLocalDb, tripId: string, code: string): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  await db.update<RowOf<TripRow>>(TRIPS_TABLE, tripId, asRow({ share_code: code, updated_at: now } as unknown as RowOf<TripRow>));
}

/**
 * Persist the fellow-traveller names on a trip (the implicit "You" is never
 * stored). `traveller_count` is kept in sync as 1 + names.length so the split
 * UI lights up automatically once anyone is added.
 */
export async function setTripTravellers(db: ShippieLocalDb, tripId: string, names: string[]): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const clean = names.map((n) => n.trim()).filter(Boolean);
  await db.update<RowOf<TripRow>>(
    TRIPS_TABLE,
    tripId,
    asRow({
      travellers: JSON.stringify(clean),
      traveller_count: 1 + clean.length,
      updated_at: now,
    } as unknown as RowOf<TripRow>),
  );
}

/** Parse a trip's stored travellers JSON into a clean name array (never throws). */
export function parseTripTravellers(trip: Pick<TripRow, 'travellers'>): string[] {
  if (!trip.travellers) return [];
  try {
    const parsed = JSON.parse(trip.travellers) as unknown;
    if (Array.isArray(parsed)) return parsed.filter((n): n is string => typeof n === 'string' && n.trim().length > 0);
  } catch { /* malformed — treat as none */ }
  return [];
}

export async function deleteTrip(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  // Delete children explicitly (no cascade)
  const cities = await db.query<RowOf<TripCityRow>>(TRIP_CITIES_TABLE, { where: { trip_id: id } });
  for (const c of cities) await db.delete(TRIP_CITIES_TABLE, c.id);
  const days = await db.query<RowOf<TripDayRow>>(TRIP_DAYS_TABLE, { where: { trip_id: id } });
  for (const d of days) {
    const items = await db.query<RowOf<ItineraryItemRow>>(ITINERARY_ITEMS_TABLE, { where: { day_id: d.id } });
    for (const i of items) await db.delete(ITINERARY_ITEMS_TABLE, i.id);
    await db.delete(TRIP_DAYS_TABLE, d.id);
  }
  const expenses = await db.query<RowOf<ExpenseRow>>(EXPENSES_TABLE, { where: { trip_id: id } });
  for (const e of expenses) await db.delete(EXPENSES_TABLE, e.id);
  await db.delete(TRIPS_TABLE, id);
}

// --- Trip cities ---

export async function addTripCity(db: ShippieLocalDb, data: Omit<TripCityRow, 'id'>): Promise<TripCityRow> {
  await ensureSchema(db);
  const row: TripCityRow = { id: newId('tc'), ...data };
  await db.insert(TRIP_CITIES_TABLE, asRow(row));
  return row;
}

export async function listTripCities(db: ShippieLocalDb, tripId: string): Promise<TripCityRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<TripCityRow>>(TRIP_CITIES_TABLE, { where: { trip_id: tripId }, orderBy: { sort_order: 'asc' } });
}

// --- Trip days ---

/**
 * Parse a loose, human-typed date like "14 Sep", "14 September", or an ISO
 * "2026-09-14" into a Date. Yearless inputs (which V8 otherwise resolves to the
 * year 2001) are pinned to the current year, rolling to next year if that date
 * has already passed — so "14 Sep" entered today always means the upcoming one.
 * Returns null when nothing sensible can be parsed.
 */
export function parseLooseDate(input: string, nowMs: number = Date.now()): Date | null {
  const str = input.trim();
  if (!str) return null;
  if (/\d{4}/.test(str)) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }
  // A yearless date must carry a day number; this rejects junk like "not a date"
  // (V8 would otherwise leniently coerce garbage to Jan 1).
  if (!/\d/.test(str)) return null;
  const now = new Date(nowMs);
  const withYear = new Date(`${str} ${now.getFullYear()}`);
  if (isNaN(withYear.getTime())) return null;
  if (withYear.getTime() < nowMs - 86_400_000) withYear.setFullYear(now.getFullYear() + 1);
  return withYear;
}

const MAX_TRIP_DAYS = 60;

/** Local YYYY-MM-DD (NOT toISOString, which shifts the day across the UTC boundary). */
function localISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function genTripDays(db: ShippieLocalDb, tripId: string, dateFrom: string, dateTo: string, defaultCity?: { name: string; colour: string }): Promise<TripDayRow[]> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const from = parseLooseDate(dateFrom, nowMs);
  let to = parseLooseDate(dateTo, nowMs);
  // A "to" that landed before "from" (e.g. "28 Dec" → "3 Jan") rolls forward a year.
  if (from && to && to.getTime() < from.getTime()) {
    to = new Date(to);
    to.setFullYear(to.getFullYear() + 1);
  }
  const days: TripDayRow[] = [];
  if (!from || !to) {
    // Fallback: a single, dateless day so the trip is still usable.
    const row: TripDayRow = {
      id: newId('day'), trip_id: tripId, day_number: 1, date: null,
      city_name: defaultCity?.name ?? null, city_colour: defaultCity?.colour ?? null,
      notes: null, updated_at: now,
    };
    await db.insert(TRIP_DAYS_TABLE, asRow(row));
    days.push(row);
    return days;
  }
  const current = new Date(from);
  let dayNum = 1;
  while (current <= to && dayNum <= MAX_TRIP_DAYS) {
    const row: TripDayRow = {
      id: newId('day'), trip_id: tripId, day_number: dayNum,
      date: localISODate(current),
      city_name: defaultCity?.name ?? null, city_colour: defaultCity?.colour ?? null,
      notes: null, updated_at: now,
    };
    await db.insert(TRIP_DAYS_TABLE, asRow(row));
    days.push(row);
    current.setDate(current.getDate() + 1);
    dayNum++;
  }
  return days;
}

export async function listTripDays(db: ShippieLocalDb, tripId: string): Promise<TripDayRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<TripDayRow>>(TRIP_DAYS_TABLE, { where: { trip_id: tripId }, orderBy: { day_number: 'asc' } });
}

// --- Itinerary items ---

export async function addItineraryItem(db: ShippieLocalDb, data: Omit<ItineraryItemRow, 'id' | 'created_at' | 'updated_at'>): Promise<ItineraryItemRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const row: ItineraryItemRow = { id: newId('item'), ...data, created_at: now, updated_at: now };
  await db.insert(ITINERARY_ITEMS_TABLE, asRow(row));
  return row;
}

export async function listDayItems(db: ShippieLocalDb, dayId: string): Promise<ItineraryItemRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<ItineraryItemRow>>(ITINERARY_ITEMS_TABLE, { where: { day_id: dayId }, orderBy: { sort_order: 'asc' } });
}

export async function reorderItems(db: ShippieLocalDb, items: Array<{ id: string; sort_order: number }>): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  for (const { id, sort_order } of items) {
    await db.update<RowOf<ItineraryItemRow>>(ITINERARY_ITEMS_TABLE, id, asRow({ sort_order, updated_at: now }));
  }
}

export async function deleteItem(db: ShippieLocalDb, id: string): Promise<void> {
  await ensureSchema(db);
  await db.delete(ITINERARY_ITEMS_TABLE, id);
}

// --- Expenses ---

export async function addExpense(db: ShippieLocalDb, data: Omit<ExpenseRow, 'id' | 'created_at' | 'updated_at'>): Promise<ExpenseRow> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const row: ExpenseRow = { id: newId('exp'), ...data, created_at: now, updated_at: now };
  await db.insert(EXPENSES_TABLE, asRow(row));
  return row;
}

export async function listTripExpenses(db: ShippieLocalDb, tripId: string): Promise<ExpenseRow[]> {
  await ensureSchema(db);
  return db.query<RowOf<ExpenseRow>>(EXPENSES_TABLE, { where: { trip_id: tripId }, orderBy: { created_at: 'asc' } });
}

// --- Exchange rates ---

export async function getRate(db: ShippieLocalDb, from: string, to: string): Promise<ExchangeRateRow | null> {
  await ensureSchema(db);
  const id = `${from}:${to}`;
  const rows = await db.query<RowOf<ExchangeRateRow>>(EXCHANGE_RATES_TABLE, { where: { id }, limit: 1 });
  return rows[0] ?? null;
}

// --- Clear all data ---

export async function clearAllData(db: ShippieLocalDb): Promise<void> {
  await ensureSchema(db);
  const tables = [
    PASSPORT_TABLE, CITIES_TABLE, SAVES_TABLE, TRIPS_TABLE,
    TRIP_CITIES_TABLE, TRIP_DAYS_TABLE, ITINERARY_ITEMS_TABLE,
    EXPENSES_TABLE, EXCHANGE_RATES_TABLE,
  ];
  for (const table of tables) {
    const rows = await db.query<{ id: string }>(table);
    for (const row of rows) await db.delete(table, row.id);
  }
}

export async function putRate(db: ShippieLocalDb, from: string, to: string, rate: number): Promise<ExchangeRateRow> {
  await ensureSchema(db);
  const id = `${from}:${to}`;
  const now = new Date().toISOString();
  const existing = await getRate(db, from, to);
  if (existing) {
    await db.update<RowOf<ExchangeRateRow>>(EXCHANGE_RATES_TABLE, id, asRow({ rate, fetched_at: now }));
    return { ...existing, rate, fetched_at: now };
  }
  const row: ExchangeRateRow = { id, from_currency: from, to_currency: to, rate, fetched_at: now };
  await db.insert(EXCHANGE_RATES_TABLE, asRow(row));
  return row;
}
