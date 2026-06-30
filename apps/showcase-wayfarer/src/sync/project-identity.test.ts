/**
 * project-identity.test.ts — tests for the identity-sync projector's
 * active-shared-trip deferral logic.
 *
 * Verifies that the identity-sync projector (projectIdentityDocToDb) does NOT
 * write rows belonging to a trip that currently has an active per-trip
 * shared-doc binding, but DOES write them after the binding is torn down and a
 * subsequent reconcile fires. Also guards that non-shared trips and
 * non-trip-scoped tables (passport, saves) are always written regardless.
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import * as Y from 'yjs';
import { projectIdentityDocToDb } from './project-identity.ts';
import {
  registerActiveSharedTrip,
  unregisterActiveSharedTrip,
} from './active-trips.ts';
import { upsertRow } from './identity-doc.ts';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema } from '../db/queries.ts';
import {
  TRIPS_TABLE,
  ITINERARY_ITEMS_TABLE,
  PASSPORT_TABLE,
  SAVES_TABLE,
} from '../db/schema.ts';
import type {
  TripRow,
  ItineraryItemRow,
  PassportRow,
  SaveRow,
} from '../db/schema.ts';
import type { LocalDbRecord } from '@shippie/local-runtime-contract';

// ---- Helpers ----

const tick = () => new Promise<void>((r) => setTimeout(r, 30));

function makeTrip(o: Partial<TripRow> = {}): TripRow & { id: string } {
  return {
    id: 'trip_active',
    name: 'Paris',
    date_from: '2026-08-01',
    date_to: '2026-08-05',
    share_code: 'word · word · code',
    traveller_count: 2,
    home_currency: 'GBP',
    travellers: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...o,
  };
}

function makeItem(o: Partial<ItineraryItemRow> = {}): ItineraryItemRow & { id: string } {
  return {
    id: 'item_x1',
    trip_id: 'trip_active',
    day_id: 'day_d1',
    save_id: null,
    time_of_day: 'AM',
    category: 'place',
    name: 'Eiffel Tower',
    note: null,
    from_save: 0,
    sort_order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...o,
  };
}

function makePassport(o: Partial<PassportRow> = {}): PassportRow & { id: string } {
  return {
    id: 'passport_p1',
    nationality_code: 'GBR',
    nationality_name: 'British',
    flag: '🇬🇧',
    home_currency: 'GBP',
    preferences: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...o,
  };
}

function makeSave(o: Partial<SaveRow> = {}): SaveRow & { id: string } {
  return {
    id: 'save_s1',
    city_id: 'city_paris',
    city_name: 'Paris',
    city_colour: '#2244aa',
    category: 'place',
    name: 'Louvre',
    note: null,
    source: null,
    in_trip_id: null,
    saved_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...o,
  };
}

// ---- Tests ----

describe('project-identity: active-trip deferral', () => {
  beforeEach(() => {
    // Ensure each test starts with a clean active-trips registry.
    unregisterActiveSharedTrip('trip_active');
    unregisterActiveSharedTrip('trip_other');
  });

  it('itinerary item for an actively-shared trip is NOT written to the DB', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    // Put the item in the identity doc.
    const item = makeItem();
    upsertRow(doc, ITINERARY_ITEMS_TABLE, item as LocalDbRecord & { id: string });

    // Register this trip as actively shared BEFORE wiring the projector.
    registerActiveSharedTrip('trip_active');

    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    // The item must NOT have been written.
    const rows = await db.query<{ id: string }>(ITINERARY_ITEMS_TABLE);
    expect(rows.some((r) => r.id === 'item_x1')).toBe(false);

    unsub();
    unregisterActiveSharedTrip('trip_active');
  });

  it('after unregistering the trip, a subsequent reconcile DOES write the deferred item', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    const item = makeItem();
    upsertRow(doc, ITINERARY_ITEMS_TABLE, item as LocalDbRecord & { id: string });

    registerActiveSharedTrip('trip_active');
    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    // Confirm still absent.
    const before = await db.query<{ id: string }>(ITINERARY_ITEMS_TABLE);
    expect(before.some((r) => r.id === 'item_x1')).toBe(false);

    // Unregister the trip — identity-sync should now write it on the next update.
    unregisterActiveSharedTrip('trip_active');

    // Trigger a doc update so the projector re-runs.
    const trip = makeTrip();
    upsertRow(doc, TRIPS_TABLE, trip as LocalDbRecord & { id: string });
    await tick();

    // Item must now be present.
    const after = await db.query<{ id: string }>(ITINERARY_ITEMS_TABLE);
    expect(after.some((r) => r.id === 'item_x1')).toBe(true);

    unsub();
  });

  it('rows for a NON-actively-shared trip ARE written (regression guard)', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    // 'trip_other' is NOT in the active registry.
    const item = makeItem({ id: 'item_other', trip_id: 'trip_other' });
    upsertRow(doc, ITINERARY_ITEMS_TABLE, item as LocalDbRecord & { id: string });

    // Only 'trip_active' is registered — 'trip_other' should pass through.
    registerActiveSharedTrip('trip_active');

    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    const rows = await db.query<{ id: string }>(ITINERARY_ITEMS_TABLE);
    expect(rows.some((r) => r.id === 'item_other')).toBe(true);

    unsub();
    unregisterActiveSharedTrip('trip_active');
  });

  it('passport rows are always written regardless of active trips', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    const passport = makePassport();
    upsertRow(doc, PASSPORT_TABLE, passport as LocalDbRecord & { id: string });

    // Register any trip as active — passport must still be written.
    registerActiveSharedTrip('trip_active');

    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    const rows = await db.query<{ id: string }>(PASSPORT_TABLE);
    expect(rows.some((r) => r.id === 'passport_p1')).toBe(true);

    unsub();
    unregisterActiveSharedTrip('trip_active');
  });

  it('saves rows are always written regardless of active trips', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    const save = makeSave();
    upsertRow(doc, SAVES_TABLE, save as LocalDbRecord & { id: string });

    registerActiveSharedTrip('trip_active');

    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    const rows = await db.query<{ id: string }>(SAVES_TABLE);
    expect(rows.some((r) => r.id === 'save_s1')).toBe(true);

    unsub();
    unregisterActiveSharedTrip('trip_active');
  });

  it('trip row itself is deferred when its id is actively shared', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const doc = new Y.Doc();

    const trip = makeTrip();
    upsertRow(doc, TRIPS_TABLE, trip as LocalDbRecord & { id: string });

    registerActiveSharedTrip('trip_active');

    const unsub = projectIdentityDocToDb(db, doc);
    await tick();

    const rows = await db.query<{ id: string }>(TRIPS_TABLE);
    expect(rows.some((r) => r.id === 'trip_active')).toBe(false);

    unsub();
    unregisterActiveSharedTrip('trip_active');
  });
});
