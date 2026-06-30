import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import { MemoryLocalDb } from './runtime.ts';
import {
  ensureSchema, getPassport, setPassport, listCities, upsertCity, getCity,
  addSave, listSaves, removeSave, setSaveTrip,
  createTrip, listTrips, getTrip, deleteTrip,
  addTripCity, listTripCities,
  genTripDays, listTripDays,
  addItineraryItem, listDayItems, reorderItems,
  addExpense, listTripExpenses,
  getRate, putRate,
} from './queries.ts';
import { seedIfEmpty } from './seed.ts';
import { SEED_CITIES } from '../data/seed-guides.ts';

const happyWindow = new Window();
beforeAll(() => {
  // @ts-ignore — intentional global shim for tests
  globalThis.window = happyWindow;
});

describe('ensureSchema', () => {
  it('creates all 9 tables without error', async () => {
    const db = new MemoryLocalDb();
    await expect(ensureSchema(db)).resolves.toBeUndefined();
  });

  it('is idempotent — can be called twice', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await expect(ensureSchema(db)).resolves.toBeUndefined();
  });
});

describe('seedIfEmpty', () => {
  let db: MemoryLocalDb;
  beforeEach(() => { db = new MemoryLocalDb(); });

  it('inserts the reference cities without choosing a passport', async () => {
    await seedIfEmpty(db);
    const cities = await listCities(db);
    expect(cities).toHaveLength(SEED_CITIES.length);
    const passport = await getPassport(db);
    expect(passport).toBeNull();
  });

  it('is idempotent — second call does not duplicate cities', async () => {
    await seedIfEmpty(db);
    await seedIfEmpty(db);
    const cities = await listCities(db);
    expect(cities).toHaveLength(SEED_CITIES.length);
  });

  it('seeded cities have guide_json', async () => {
    await seedIfEmpty(db);
    const cities = await listCities(db);
    for (const c of cities) {
      expect(c.guide_json).toBeTruthy();
      const guide = JSON.parse(c.guide_json as string);
      expect(guide.tagline).toBeTruthy();
    }
  });
});

describe('saves CRUD', () => {
  let db: MemoryLocalDb;
  beforeEach(async () => {
    db = new MemoryLocalDb();
    await ensureSchema(db);
  });

  it('addSave + listSaves round-trips', async () => {
    await addSave(db, {
      city_id: 'c1', city_name: 'Tokyo', city_colour: '#2d3a8c',
      category: 'place', name: 'Golden Gai', note: 'Tiny bars',
      source: 'guide', in_trip_id: null,
    });
    const saves = await listSaves(db);
    expect(saves).toHaveLength(1);
    expect(saves[0]!.name).toBe('Golden Gai');
  });

  it('listSaves filters by category', async () => {
    await addSave(db, { city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', category: 'place', name: 'A', source: 'guide', in_trip_id: null });
    await addSave(db, { city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', category: 'food', name: 'B', source: 'guide', in_trip_id: null });
    const food = await listSaves(db, { category: 'food' });
    expect(food).toHaveLength(1);
    expect(food[0]!.name).toBe('B');
  });

  it('listSaves filters by city_name', async () => {
    await addSave(db, { city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', category: 'place', name: 'A', source: 'guide', in_trip_id: null });
    await addSave(db, { city_id: 'c2', city_name: 'Lisbon', city_colour: '#000', category: 'food', name: 'B', source: 'guide', in_trip_id: null });
    const tokyo = await listSaves(db, { city_name: 'Tokyo' });
    expect(tokyo).toHaveLength(1);
  });

  it('removeSave deletes row', async () => {
    const save = await addSave(db, { city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', category: 'place', name: 'X', source: 'guide', in_trip_id: null });
    await removeSave(db, save.id);
    expect(await listSaves(db)).toHaveLength(0);
  });

  it('setSaveTrip sets in_trip_id', async () => {
    const save = await addSave(db, { city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', category: 'place', name: 'X', source: 'guide', in_trip_id: null });
    await setSaveTrip(db, save.id, 'trip_abc');
    const saves = await listSaves(db);
    expect(saves[0]!.in_trip_id).toBe('trip_abc');
  });
});

describe('trips CRUD', () => {
  let db: MemoryLocalDb;
  beforeEach(async () => {
    db = new MemoryLocalDb();
    await ensureSchema(db);
  });

  it('createTrip + listTrips + getTrip', async () => {
    const trip = await createTrip(db, {
      name: 'Japan Leg', date_from: '2026-09-14', date_to: '2026-09-28',
      share_code: null, traveller_count: 1, home_currency: 'GBP',
    });
    expect(trip.id).toBeTruthy();
    const trips = await listTrips(db);
    expect(trips).toHaveLength(1);
    const fetched = await getTrip(db, trip.id);
    expect(fetched?.name).toBe('Japan Leg');
  });

  it('deleteTrip removes children', async () => {
    const trip = await createTrip(db, { name: 'T', date_from: '2026-01-01', date_to: '2026-01-03', share_code: null, traveller_count: 1, home_currency: 'GBP' });
    await addTripCity(db, { trip_id: trip.id, city_id: 'c1', city_name: 'Tokyo', city_colour: '#000', sort_order: 0 });
    const days = await genTripDays(db, trip.id, '2026-01-01', '2026-01-03');
    const firstDay = days[0];
    if (firstDay) {
      await addItineraryItem(db, { trip_id: trip.id, day_id: firstDay.id, save_id: null, time_of_day: 'AM', category: 'place', name: 'X', note: null, from_save: 0, sort_order: 0 });
    }

    await deleteTrip(db, trip.id);
    expect(await listTrips(db)).toHaveLength(0);
    expect(await listTripCities(db, trip.id)).toHaveLength(0);
    expect(await listTripDays(db, trip.id)).toHaveLength(0);
  });
});

describe('genTripDays', () => {
  let db: MemoryLocalDb;
  beforeEach(async () => { db = new MemoryLocalDb(); await ensureSchema(db); });

  it('generates the correct number of days for a date range', async () => {
    const trip = await createTrip(db, { name: 'T', date_from: '2026-09-14', date_to: '2026-09-16', share_code: null, traveller_count: 1, home_currency: 'GBP' });
    const days = await genTripDays(db, trip.id, '2026-09-14', '2026-09-16');
    expect(days).toHaveLength(3);
    expect(days[0]!.day_number).toBe(1);
    expect(days[2]!.day_number).toBe(3);
  });
});

describe('exchange rates', () => {
  let db: MemoryLocalDb;
  beforeEach(async () => { db = new MemoryLocalDb(); await ensureSchema(db); });

  it('putRate + getRate uses synthetic id "from:to"', async () => {
    await putRate(db, 'GBP', 'JPY', 185.5);
    const rate = await getRate(db, 'GBP', 'JPY');
    expect(rate).not.toBeNull();
    expect(rate?.id).toBe('GBP:JPY');
    expect(rate?.rate).toBe(185.5);
  });

  it('putRate upserts — second call updates the rate', async () => {
    await putRate(db, 'GBP', 'THB', 44.0);
    await putRate(db, 'GBP', 'THB', 45.0);
    const rate = await getRate(db, 'GBP', 'THB');
    expect(rate?.rate).toBe(45.0);
  });
});

describe('upsertCity id preservation (regression: generated cities were un-navigable)', () => {
  it('assigns a real id when the caller passes id: undefined for a new city', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    // The generate path calls upsertCity with { id: existing?.id, ... } = id:undefined.
    const city = await upsertCity(db, {
      id: undefined,
      name: 'Marrakech', country: 'Morocco', colour: '#c00',
      tagline: 'Red City', vibe: 'desert',
      guide_json: '{}', generated_at: new Date().toISOString(),
    });
    expect(city.id).toBeTruthy();
    expect(city.id).toMatch(/^city_/);
    // …and the inserted row is queryable by that id (so navigation can open it).
    const found = await getCity(db, city.id);
    expect(found?.name).toBe('Marrakech');
  });
});
