import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import { MemoryLocalDb } from '../db/runtime.ts';
import {
  ensureSchema,
  upsertCity,
  addSave,
  createTrip,
  addTripCity,
  genTripDays,
  addItineraryItem,
  addExpense,
  putRate,
  setPassport,
  listCities,
  listSaves,
  listTrips,
  listTripCities,
  listTripDays,
  listDayItems,
  listTripExpenses,
} from '../db/queries.ts';
import { exportAll, importAll } from './export.ts';

async function buildSeededDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);

  await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });

  const tokyo = await upsertCity(db, {
    id: 'city_tokyo',
    name: 'Tokyo',
    country: 'Japan',
    colour: '#2d3a8c',
    tagline: 'Order inside the chaos.',
    guide_json: null,
  });

  const lisbon = await upsertCity(db, {
    id: 'city_lisbon',
    name: 'Lisbon',
    country: 'Portugal',
    colour: '#7a1a3c',
    tagline: null,
    guide_json: null,
  });

  const save1 = await addSave(db, {
    city_id: tokyo.id,
    city_name: 'Tokyo',
    city_colour: '#2d3a8c',
    category: 'place',
    name: 'Golden Gai',
    note: 'Tiny bars.',
    source: 'guide',
    in_trip_id: null,
  });

  const save2 = await addSave(db, {
    city_id: lisbon.id,
    city_name: 'Lisbon',
    city_colour: '#7a1a3c',
    category: 'food',
    name: 'Pasteis de Belem',
    note: null,
    source: 'guide',
    in_trip_id: null,
  });

  const trip = await createTrip(db, {
    name: 'Japan & Portugal',
    date_from: '2026-09-14',
    date_to: '2026-09-28',
    share_code: null,
    traveller_count: 2,
    home_currency: 'GBP',
  });

  await addTripCity(db, {
    trip_id: trip.id,
    city_id: tokyo.id,
    city_name: 'Tokyo',
    city_colour: '#2d3a8c',
    sort_order: 0,
  });

  const days = await genTripDays(db, trip.id, '2026-09-14', '2026-09-16');
  const day = days[0]!;

  await addItineraryItem(db, {
    trip_id: trip.id,
    day_id: day.id,
    save_id: save1.id,
    time_of_day: 'PM',
    category: 'place',
    name: 'Golden Gai',
    note: 'Tiny bars.',
    from_save: 1,
    sort_order: 0,
  });

  await addExpense(db, {
    trip_id: trip.id,
    day_id: day.id,
    amount_local: 1200,
    currency: 'JPY',
    amount_home: 6.5,
    exchange_rate: 184.6,
    rate_timestamp: new Date().toISOString(),
    description: 'Ramen',
    category: 'food',
    paid_by: null,
    split: 0,
  });

  await putRate(db, 'GBP', 'JPY', 184.6);

  return { db, tokyo, lisbon, save1, save2, trip, days };
}

// ---- exportAll tests ----

describe('exportAll', () => {
  it('returns version:1 and exported_at', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.version).toBe(1);
    expect(typeof result.exported_at).toBe('string');
    expect(result.exported_at).toContain('T'); // ISO format
  });

  it('captures all 9 tables', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(Array.isArray(result.tables.passport)).toBe(true);
    expect(Array.isArray(result.tables.cities)).toBe(true);
    expect(Array.isArray(result.tables.saves)).toBe(true);
    expect(Array.isArray(result.tables.trips)).toBe(true);
    expect(Array.isArray(result.tables.trip_cities)).toBe(true);
    expect(Array.isArray(result.tables.trip_days)).toBe(true);
    expect(Array.isArray(result.tables.itinerary_items)).toBe(true);
    expect(Array.isArray(result.tables.expenses)).toBe(true);
    expect(Array.isArray(result.tables.exchange_rates)).toBe(true);
  });

  it('captures seeded passport row', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.passport).toHaveLength(1);
    expect(result.tables.passport[0]!.nationality_code).toBe('GB');
  });

  it('captures 2 cities', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.cities).toHaveLength(2);
    const names = result.tables.cities.map((c) => c.name).sort();
    expect(names).toEqual(['Lisbon', 'Tokyo']);
  });

  it('captures 2 saves', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.saves).toHaveLength(2);
  });

  it('captures 1 trip', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.trips).toHaveLength(1);
    expect(result.tables.trips[0]!.name).toBe('Japan & Portugal');
  });

  it('captures trip_cities', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.trip_cities).toHaveLength(1);
  });

  it('captures 3 trip_days', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.trip_days).toHaveLength(3);
  });

  it('captures 1 itinerary item', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.itinerary_items).toHaveLength(1);
    expect(result.tables.itinerary_items[0]!.name).toBe('Golden Gai');
  });

  it('captures 1 expense', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.expenses).toHaveLength(1);
    expect(result.tables.expenses[0]!.currency).toBe('JPY');
  });

  it('captures 1 exchange rate', async () => {
    const { db } = await buildSeededDb();
    const result = await exportAll(db);
    expect(result.tables.exchange_rates).toHaveLength(1);
    expect(result.tables.exchange_rates[0]!.rate).toBe(184.6);
  });
});

// ---- importAll round-trip tests ----

describe('importAll — round-trip', () => {
  it('importAll into a fresh db round-trips counts (all tables)', async () => {
    const { db: source } = await buildSeededDb();
    const exported = await exportAll(source);

    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await importAll(fresh, exported);

    expect(await listCities(fresh)).toHaveLength(2);
    expect(await listSaves(fresh)).toHaveLength(2);
    expect(await listTrips(fresh)).toHaveLength(1);
    const trips = await listTrips(fresh);
    const tripId = trips[0]!.id;
    expect(await listTripCities(fresh, tripId)).toHaveLength(1);
    expect(await listTripDays(fresh, tripId)).toHaveLength(3);
    const days = await listTripDays(fresh, tripId);
    expect(await listDayItems(fresh, days[0]!.id)).toHaveLength(1);
    expect(await listTripExpenses(fresh, tripId)).toHaveLength(1);
  });

  it('importAll preserves row data (city name, save name)', async () => {
    const { db: source } = await buildSeededDb();
    const exported = await exportAll(source);

    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await importAll(fresh, exported);

    const cities = await listCities(fresh);
    const names = cities.map((c) => c.name).sort();
    expect(names).toEqual(['Lisbon', 'Tokyo']);

    const saves = await listSaves(fresh);
    const saveNames = saves.map((s) => s.name).sort();
    expect(saveNames).toContain('Golden Gai');
    expect(saveNames).toContain('Pasteis de Belem');
  });

  it('re-import is idempotent — no duplicate rows', async () => {
    const { db: source } = await buildSeededDb();
    const exported = await exportAll(source);

    const target = new MemoryLocalDb();
    await ensureSchema(target);

    // Import twice
    await importAll(target, exported);
    await importAll(target, exported);

    // Counts must not double
    expect(await listCities(target)).toHaveLength(2);
    expect(await listSaves(target)).toHaveLength(2);
    expect(await listTrips(target)).toHaveLength(1);
    const trips = await listTrips(target);
    expect(await listTripCities(target, trips[0]!.id)).toHaveLength(1);
    expect(await listTripDays(target, trips[0]!.id)).toHaveLength(3);
    expect(await listTripExpenses(target, trips[0]!.id)).toHaveLength(1);
  });

  it('importAll rejects invalid format (no version field)', async () => {
    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await expect(importAll(fresh, { tables: {} })).rejects.toThrow();
  });

  it('importAll rejects non-object input', async () => {
    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await expect(importAll(fresh, 'garbage')).rejects.toThrow();
  });

  it('importAll rejects wrong version', async () => {
    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await expect(importAll(fresh, { version: 2, tables: {} })).rejects.toThrow();
  });
});
