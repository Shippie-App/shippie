/**
 * Phase 5 live-wiring tests — the doc + projector + create-trip path.
 *
 * No real WebSocket: two Y.Docs are wired with a manual "fake transport"
 * (a doc.on('update') pipe that copies encrypted-equivalent updates between
 * them). This exercises exactly what the relay does on the wire — encode an
 * update on A, apply it on B — minus the WebSocket + AES layer (covered by
 * crypto.test.ts). It proves:
 *
 *  1. Opening a shared trip (bind + project) materialises/updates the local
 *     trip rows from the doc.
 *  2. A write on a shared trip lands in the doc and (via projector) in
 *     local-db exactly once — no duplicate row.
 *  3. Join-by-code where no local trip exists → projector creates the trip
 *     + days + items from the doc meta/arrays.
 */
import { describe, it, expect } from 'bun:test';
import * as Y from 'yjs';
import {
  initTripDoc, applyAddItem, applyAddExpense, readTripId,
} from './trip-doc.ts';
import { projectDocToDb } from './project.ts';
import { MemoryLocalDb } from '../db/runtime.ts';
import {
  ensureSchema, getTrip, listTripDays, listDayItems, listTripExpenses, listTripCities,
} from '../db/queries.ts';
import type { TripRow, TripDayRow, TripCityRow, ItineraryItemRow, ExpenseRow } from '../db/schema.ts';

const SHARE_CODE = 'mango · river · temple · rain · silk · seven';

function makeTrip(o: Partial<TripRow> = {}): TripRow {
  return {
    id: 'trip_origin', name: 'Japan & Thailand',
    date_from: '2026-09-14', date_to: '2026-09-16',
    share_code: SHARE_CODE, traveller_count: 1, home_currency: 'GBP',
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...o,
  };
}
function makeDay(o: Partial<TripDayRow> = {}): TripDayRow {
  return {
    id: 'day_1', trip_id: 'trip_origin', day_number: 1, date: '2026-09-14',
    city_name: 'Tokyo', city_colour: '#2d3a8c', notes: null,
    updated_at: new Date().toISOString(), ...o,
  };
}
function makeCity(o: Partial<TripCityRow> = {}): TripCityRow {
  return {
    id: 'tc_1', trip_id: 'trip_origin', city_id: 'city_tokyo',
    city_name: 'Tokyo', city_colour: '#2d3a8c', sort_order: 0, ...o,
  };
}
function makeItem(o: Partial<ItineraryItemRow> = {}): ItineraryItemRow {
  return {
    id: 'item_1', trip_id: 'trip_origin', day_id: 'day_1', save_id: null,
    time_of_day: 'AM', category: 'place', name: 'Golden Gai', note: null,
    from_save: 0, sort_order: 0,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...o,
  };
}
function makeExpense(o: Partial<ExpenseRow> = {}): ExpenseRow {
  return {
    id: 'exp_1', trip_id: 'trip_origin', day_id: null, amount_local: 12,
    currency: 'JPY', amount_home: 0.06, exchange_rate: 0.005, rate_timestamp: null,
    description: 'Ramen', category: 'Food', paid_by: null, split: null,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...o,
  };
}

/** Fake transport: live-pipe every update from `from` into `to` (one-way). */
function pipe(from: Y.Doc, to: Y.Doc): () => void {
  const handler = (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return; // avoid echo loops
    Y.applyUpdate(to, update, 'remote');
  };
  from.on('update', handler);
  return () => from.off('update', handler);
}

const tick = () => new Promise((r) => setTimeout(r, 15));

describe('bind-on-open: projector materialises/updates the local trip', () => {
  it('projecting a doc seeded from a local trip keeps the trip + items in db', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = makeTrip();
    const doc = new Y.Doc();
    initTripDoc(doc, trip, [makeDay()], [makeItem()], [], [makeCity()]);

    const unproject = projectDocToDb(db, 'trip_origin', doc, { shareCode: SHARE_CODE });
    await tick();

    const t = await getTrip(db, 'trip_origin');
    expect(t).not.toBeNull();
    const items = await listDayItems(db, 'day_1');
    expect(items.some((i) => i.id === 'item_1')).toBe(true);
    unproject();
  });

  it('REGRESSION: seed-before-project preserves the originator\'s existing items', async () => {
    // Originator already has a trip + day + item in local-db.
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = makeTrip();
    await db.insert('trips', trip as any);
    await db.insert('trip_days', makeDay() as any);
    await db.insert('itinerary_items', makeItem({ id: 'existing_item' }) as any);

    // The hook seeds the doc from local state FIRST, then projects.
    const doc = new Y.Doc();
    initTripDoc(doc, trip, [makeDay()], [makeItem({ id: 'existing_item' })], [], [makeCity()]);
    const unproject = projectDocToDb(db, 'trip_origin', doc, { shareCode: SHARE_CODE });
    await tick();

    // The existing item must NOT have been wiped by an empty-doc reconcile.
    const items = await listDayItems(db, 'day_1');
    expect(items.some((i) => i.id === 'existing_item')).toBe(true);
    unproject();
  });
});

describe('shared write: lands in doc AND db exactly once (no dup)', () => {
  it('applyAddItem → projector inserts a single local row', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = makeTrip();
    const doc = new Y.Doc();
    initTripDoc(doc, trip, [makeDay()], [], [], [makeCity()]);
    const unproject = projectDocToDb(db, 'trip_origin', doc, { shareCode: SHARE_CODE });
    await tick();

    // Simulate a shared write (what TripDetail.writeItem does when shared)
    applyAddItem(doc, makeItem({ id: 'item_new', name: 'Shrine' }));
    await tick();

    const items = await listDayItems(db, 'day_1');
    const matching = items.filter((i) => i.id === 'item_new');
    expect(matching).toHaveLength(1); // exactly once, no double-insert
    expect(matching[0]!.name).toBe('Shrine');
    unproject();
  });

  it('applyAddItem twice with same id is idempotent (no dup)', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = makeTrip();
    const doc = new Y.Doc();
    initTripDoc(doc, trip, [makeDay()], [], [], [makeCity()]);
    const unproject = projectDocToDb(db, 'trip_origin', doc, { shareCode: SHARE_CODE });
    await tick();

    applyAddItem(doc, makeItem({ id: 'item_dup', name: 'Park' }));
    applyAddItem(doc, makeItem({ id: 'item_dup', name: 'Park' })); // second call is a no-op
    await tick();

    const items = await listDayItems(db, 'day_1');
    expect(items.filter((i) => i.id === 'item_dup')).toHaveLength(1);
    unproject();
  });

  it('shared expense write lands once in db', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = makeTrip();
    const doc = new Y.Doc();
    initTripDoc(doc, trip, [makeDay()], [], [], [makeCity()]);
    const unproject = projectDocToDb(db, 'trip_origin', doc, { shareCode: SHARE_CODE });
    await tick();

    applyAddExpense(doc, makeExpense({ id: 'exp_new', description: 'Sushi' }));
    await tick();

    const exps = await listTripExpenses(db, 'trip_origin');
    expect(exps.filter((e) => e.id === 'exp_new')).toHaveLength(1);
    unproject();
  });
});

describe('join-by-code: projector creates trip + days + items from the doc', () => {
  it('a joiner with an empty db materialises the full trip from a synced doc', async () => {
    // --- Originator side (device A) ---
    const docA = new Y.Doc();
    const trip = makeTrip();
    initTripDoc(docA, trip, [makeDay(), makeDay({ id: 'day_2', day_number: 2, date: '2026-09-15' })],
      [makeItem()], [makeExpense()], [makeCity()]);

    // --- Joiner side (device B) — empty local db, fresh doc ---
    const joinerDb = new MemoryLocalDb();
    await ensureSchema(joinerDb);
    const docB = new Y.Doc();

    // Wire the fake transport A → B (simulating relay state-vector delivery)
    const stop = pipe(docA, docB);
    // Deliver the current state of A to B (initial state vector)
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');

    // The joiner resolves the originator trip id from doc meta
    const resolvedTripId = readTripId(docB);
    expect(resolvedTripId).toBe('trip_origin');

    // Project B's doc → joiner db (this is what App.handleJoinByCode does)
    const unproject = projectDocToDb(joinerDb, resolvedTripId!, docB, { shareCode: SHARE_CODE });
    await tick();

    // The joiner now has the trip, both days, the item, the expense, the city
    const t = await getTrip(joinerDb, 'trip_origin');
    expect(t).not.toBeNull();
    expect(t!.name).toBe('Japan & Thailand');
    expect(t!.share_code).toBe(SHARE_CODE);

    const days = await listTripDays(joinerDb, 'trip_origin');
    expect(days).toHaveLength(2);

    const cities = await listTripCities(joinerDb, 'trip_origin');
    expect(cities.some((c) => c.city_name === 'Tokyo')).toBe(true);

    const items = await listDayItems(joinerDb, 'day_1');
    expect(items.some((i) => i.id === 'item_1')).toBe(true);

    const exps = await listTripExpenses(joinerDb, 'trip_origin');
    expect(exps.some((e) => e.id === 'exp_1')).toBe(true);

    stop();
    unproject();
  });

  it('a later add on A propagates to the joiner B via the pipe + projector', async () => {
    const docA = new Y.Doc();
    const trip = makeTrip();
    initTripDoc(docA, trip, [makeDay()], [makeItem()], [], [makeCity()]);

    const joinerDb = new MemoryLocalDb();
    await ensureSchema(joinerDb);
    const docB = new Y.Doc();
    const stop = pipe(docA, docB);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');

    const unproject = projectDocToDb(joinerDb, 'trip_origin', docB, { shareCode: SHARE_CODE });
    await tick();

    // A adds a new item after the join
    applyAddItem(docA, makeItem({ id: 'item_late', name: 'Late add' }));
    await tick();

    const items = await listDayItems(joinerDb, 'day_1');
    expect(items.some((i) => i.id === 'item_late')).toBe(true);

    stop();
    unproject();
  });
});
