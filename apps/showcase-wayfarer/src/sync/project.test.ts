/**
 * Task 5.3 tests — trip-doc.ts + project.ts (CRDT convergence, no network)
 *
 * Two Y.Docs are synced by manually piping encodeStateAsUpdate / applyUpdate —
 * no WebSocket, no relay, pure CRDT. Tests verify:
 *  - An item added on doc A appears on doc B after manual sync
 *  - A delete (tombstone) on A removes it from B
 *  - projectDocToDb writes items into local-db and removes tombstoned ones
 */
import { describe, it, expect } from 'bun:test';
import * as Y from 'yjs';
import { initTripDoc, applyAddItem, applyRemoveItem, readItems } from './trip-doc.ts';
import { projectDocToDb } from './project.ts';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, listDayItems } from '../db/queries.ts';
import type { TripRow, ItineraryItemRow } from '../db/schema.ts';

function makeTrip(overrides: Partial<TripRow> = {}): TripRow {
  return {
    id: 'trip_1',
    name: 'Test Trip',
    date_from: '2026-09-14',
    date_to: '2026-09-16',
    share_code: 'mango · river · temple · rain · silk · seven',
    traveller_count: 1,
    home_currency: 'GBP',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeItem(overrides: Partial<ItineraryItemRow> = {}): ItineraryItemRow {
  return {
    id: 'item_1',
    trip_id: 'trip_1',
    day_id: 'day_1',
    save_id: null,
    time_of_day: 'AM',
    category: 'place',
    name: 'Golden Gai',
    note: null,
    from_save: 0,
    sort_order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

/** Sync doc A → doc B via encodeStateAsUpdate (no network). */
function syncAtoB(a: Y.Doc, b: Y.Doc): void {
  const update = Y.encodeStateAsUpdate(a);
  Y.applyUpdate(b, update);
}

describe('trip-doc: CRDT convergence (no network)', () => {
  it('item added on doc A appears on doc B after manual sync', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const trip = makeTrip();
    const item = makeItem();

    initTripDoc(docA, trip, [item], []);
    syncAtoB(docA, docB);

    const itemsOnB = readItems(docB);
    expect(itemsOnB).toHaveLength(1);
    expect(itemsOnB[0]!.id).toBe('item_1');
    expect(itemsOnB[0]!.name).toBe('Golden Gai');
  });

  it('delete on doc A removes item from doc B', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const trip = makeTrip();
    const item = makeItem();

    initTripDoc(docA, trip, [item], []);
    syncAtoB(docA, docB);

    // Delete item on A
    applyRemoveItem(docA, 'item_1');
    syncAtoB(docA, docB);

    const itemsOnB = readItems(docB);
    expect(itemsOnB).toHaveLength(0);
  });

  it('two docs converge when both add different items and are synced both ways', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const trip = makeTrip();

    initTripDoc(docA, trip, [], []);
    initTripDoc(docB, trip, [], []);

    applyAddItem(docA, makeItem({ id: 'item_a', name: 'From A' }));
    applyAddItem(docB, makeItem({ id: 'item_b', name: 'From B' }));

    // Sync A→B then B→A
    syncAtoB(docA, docB);
    syncAtoB(docB, docA);

    const itemsA = readItems(docA);
    const itemsB = readItems(docB);
    expect(itemsA).toHaveLength(2);
    expect(itemsB).toHaveLength(2);
    const namesA = itemsA.map((i) => i.name).sort();
    const namesB = itemsB.map((i) => i.name).sort();
    expect(namesA).toEqual(['From A', 'From B']);
    expect(namesB).toEqual(['From A', 'From B']);
  });
});

describe('projectDocToDb: reconcile Y.Doc → local-db', () => {
  it('items in the doc are written to local-db', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const doc = new Y.Doc();
    const trip = makeTrip();
    const item = makeItem({ day_id: 'day_1' });

    initTripDoc(doc, trip, [item], []);

    // Give projector a tick to run (it reconciles via doc.on('update') + initial sync)
    const unsubscribe = projectDocToDb(db, 'trip_1', doc);
    // Wait for the async reconcile
    await new Promise((r) => setTimeout(r, 10));

    const localItems = await listDayItems(db, 'day_1');
    expect(localItems.length).toBeGreaterThanOrEqual(1);
    expect(localItems.some((i) => i.id === 'item_1')).toBe(true);

    unsubscribe();
  });

  it('items removed from the doc are deleted from local-db', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const doc = new Y.Doc();
    const trip = makeTrip();
    const item = makeItem({ day_id: 'day_1' });

    initTripDoc(doc, trip, [item], []);
    const unsubscribe = projectDocToDb(db, 'trip_1', doc);
    await new Promise((r) => setTimeout(r, 10));

    // Tombstone the item
    applyRemoveItem(doc, 'item_1');
    await new Promise((r) => setTimeout(r, 10));

    const localItems = await listDayItems(db, 'day_1');
    expect(localItems.some((i) => i.id === 'item_1')).toBe(false);

    unsubscribe();
  });
});
