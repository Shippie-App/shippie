import type { ShippieLocalDb, LocalDbRecord } from '@shippie/local-runtime-contract';
import {
  PASSPORT_TABLE,
  CITIES_TABLE,
  SAVES_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  EXPENSES_TABLE,
  EXCHANGE_RATES_TABLE,
  type PassportRow,
  type CityRow,
  type SaveRow,
  type TripRow,
  type TripCityRow,
  type TripDayRow,
  type ItineraryItemRow,
  type ExpenseRow,
  type ExchangeRateRow,
} from '../db/schema.ts';
import { ensureSchema } from '../db/queries.ts';

export interface WayfarerExport {
  version: 1;
  exported_at: string;
  tables: {
    passport: PassportRow[];
    cities: CityRow[];
    saves: SaveRow[];
    trips: TripRow[];
    trip_cities: TripCityRow[];
    trip_days: TripDayRow[];
    itinerary_items: ItineraryItemRow[];
    expenses: ExpenseRow[];
    exchange_rates: ExchangeRateRow[];
  };
}

type RowOf<T> = T & LocalDbRecord;

export async function exportAll(db: ShippieLocalDb): Promise<WayfarerExport> {
  await ensureSchema(db);
  const [
    passport,
    cities,
    saves,
    trips,
    trip_cities,
    trip_days,
    itinerary_items,
    expenses,
    exchange_rates,
  ] = await Promise.all([
    db.query<RowOf<PassportRow>>(PASSPORT_TABLE),
    db.query<RowOf<CityRow>>(CITIES_TABLE),
    db.query<RowOf<SaveRow>>(SAVES_TABLE),
    db.query<RowOf<TripRow>>(TRIPS_TABLE),
    db.query<RowOf<TripCityRow>>(TRIP_CITIES_TABLE),
    db.query<RowOf<TripDayRow>>(TRIP_DAYS_TABLE),
    db.query<RowOf<ItineraryItemRow>>(ITINERARY_ITEMS_TABLE),
    db.query<RowOf<ExpenseRow>>(EXPENSES_TABLE),
    db.query<RowOf<ExchangeRateRow>>(EXCHANGE_RATES_TABLE),
  ]);

  return {
    version: 1,
    exported_at: new Date().toISOString(),
    tables: {
      passport,
      cities,
      saves,
      trips,
      trip_cities,
      trip_days,
      itinerary_items,
      expenses,
      exchange_rates,
    },
  };
}

export function triggerExportDownload(data: WayfarerExport): void {
  const dateStr = data.exported_at.slice(0, 10); // YYYY-MM-DD
  const filename = `wayfarer-export-${dateStr}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isExportShape(v: unknown): v is WayfarerExport {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  if (obj['version'] !== 1) return false;
  if (typeof obj['exported_at'] !== 'string') return false;
  const tables = obj['tables'];
  if (!tables || typeof tables !== 'object') return false;
  const t = tables as Record<string, unknown>;
  return (
    Array.isArray(t['passport']) &&
    Array.isArray(t['cities']) &&
    Array.isArray(t['saves']) &&
    Array.isArray(t['trips']) &&
    Array.isArray(t['trip_cities']) &&
    Array.isArray(t['trip_days']) &&
    Array.isArray(t['itinerary_items']) &&
    Array.isArray(t['expenses']) &&
    Array.isArray(t['exchange_rates'])
  );
}

async function upsertRow<T extends { id: string }>(
  db: ShippieLocalDb,
  table: string,
  row: T,
): Promise<void> {
  const id = row.id;
  const existing = await db.query<RowOf<T>>(table, { where: { id }, limit: 1 });
  if (existing.length > 0) {
    await db.update<RowOf<T>>(table, id, row as RowOf<T>);
  } else {
    await db.insert<RowOf<T>>(table, row as RowOf<T>);
  }
}

export async function importAll(db: ShippieLocalDb, data: unknown): Promise<void> {
  if (!isExportShape(data)) {
    throw new Error('Invalid export format: expected {version:1, tables:{...}}');
  }
  await ensureSchema(db);

  const t = data.tables;

  for (const row of t.passport) await upsertRow(db, PASSPORT_TABLE, row);
  for (const row of t.cities) await upsertRow(db, CITIES_TABLE, row);
  for (const row of t.saves) await upsertRow(db, SAVES_TABLE, row);
  for (const row of t.trips) await upsertRow(db, TRIPS_TABLE, row);
  for (const row of t.trip_cities) await upsertRow(db, TRIP_CITIES_TABLE, row);
  for (const row of t.trip_days) await upsertRow(db, TRIP_DAYS_TABLE, row);
  for (const row of t.itinerary_items) await upsertRow(db, ITINERARY_ITEMS_TABLE, row);
  for (const row of t.expenses) await upsertRow(db, EXPENSES_TABLE, row);
  for (const row of t.exchange_rates) await upsertRow(db, EXCHANGE_RATES_TABLE, row);
}
