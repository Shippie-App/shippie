/**
 * identity-sync.test.ts — CRDT convergence tests for the full-identity sync.
 *
 * Two Y.Docs are wired with a manual "fake transport" that copies updates
 * between them via Y.encodeStateAsUpdate / Y.applyUpdate — no WebSocket, no
 * relay, pure CRDT. Mirrors the harness used in live-sync.test.ts /
 * project.test.ts.
 *
 * Critical test: #3 (no-clobber on convergence) — absence of a row in device
 * B's doc must NOT delete the row from device A. This proves the core
 * correctness invariant: absence ≠ delete.
 */
import { describe, it, expect } from 'bun:test';
import * as Y from 'yjs';
import { createIdentitySync } from './identity-sync.ts';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema } from '../db/queries.ts';
import {
  TRIPS_TABLE,
  PASSPORT_TABLE,
  SAVES_TABLE,
} from '../db/schema.ts';
import type { TripRow, PassportRow, SaveRow } from '../db/schema.ts';
import type { LocalDbRecord } from '@shippie/local-runtime-contract';

// ---- Row factories ----

function makeTrip(o: Partial<TripRow> = {}): TripRow & { id: string } {
  return {
    id: 'trip_t1',
    name: 'Tokyo',
    date_from: '2026-09-14',
    date_to: '2026-09-16',
    share_code: null,
    traveller_count: 1,
    home_currency: 'GBP',
    travellers: null,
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
    city_id: 'city_tokyo',
    city_name: 'Tokyo',
    city_colour: '#2d3a8c',
    category: 'place',
    name: 'Senso-ji Temple',
    note: null,
    source: null,
    in_trip_id: null,
    saved_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...o,
  };
}

// ---- Helpers ----

/** Wait for async projector to settle. */
const tick = () => new Promise<void>((r) => setTimeout(r, 20));

/**
 * Apply A's current state to B (and optionally vice versa) in one shot.
 * This simulates the relay delivering the full state-vector on initial join.
 */
function exchange(a: Y.Doc, b: Y.Doc, bidirectional = false): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  if (bidirectional) Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

// ---- Tests ----

describe('identity-sync: local insert propagates to peer', () => {
  it('onLocalUpsert on device A is visible on device B after state-vector exchange', async () => {
    const dbA = new MemoryLocalDb();
    const dbB = new MemoryLocalDb();
    await ensureSchema(dbA);
    await ensureSchema(dbB);

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const syncA = await createIdentitySync({ db: dbA, doc: docA });
    const syncB = await createIdentitySync({ db: dbB, doc: docB });

    // A inserts a trip locally and notifies the sync layer.
    const trip = makeTrip({ id: 't1', name: 'Tokyo' });
    await dbA.insert(TRIPS_TABLE, trip as LocalDbRecord);
    syncA.onLocalUpsert(TRIPS_TABLE, trip);

    // Propagate A → B (simulates relay delivering state to B).
    exchange(docA, docB);
    await tick();

    // B's DB should now have the trip.
    const rows = await dbB.query<{ id: string; name: string }>(TRIPS_TABLE);
    expect(rows.some((r) => r.id === 't1' && r.name === 'Tokyo')).toBe(true);

    syncA.destroy();
    syncB.destroy();
  });
});

describe('identity-sync: delete propagates as tombstone', () => {
  it('onLocalDelete on A removes the row from B after propagation', async () => {
    const dbA = new MemoryLocalDb();
    const dbB = new MemoryLocalDb();
    await ensureSchema(dbA);
    await ensureSchema(dbB);

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const syncA = await createIdentitySync({ db: dbA, doc: docA });
    const syncB = await createIdentitySync({ db: dbB, doc: docB });

    // Insert on A.
    const trip = makeTrip({ id: 't2', name: 'Osaka' });
    await dbA.insert(TRIPS_TABLE, trip as LocalDbRecord);
    syncA.onLocalUpsert(TRIPS_TABLE, trip);

    // Propagate A → B so B has the row.
    exchange(docA, docB);
    await tick();
    const beforeDelete = await dbB.query<{ id: string }>(TRIPS_TABLE);
    expect(beforeDelete.some((r) => r.id === 't2')).toBe(true);

    // Delete on A.
    await dbA.delete(TRIPS_TABLE, 't2');
    syncA.onLocalDelete(TRIPS_TABLE, 't2');

    // Propagate A → B again.
    exchange(docA, docB);
    await tick();

    // Row must be gone from B.
    const afterDelete = await dbB.query<{ id: string }>(TRIPS_TABLE);
    expect(afterDelete.some((r) => r.id === 't2')).toBe(false);

    syncA.destroy();
    syncB.destroy();
  });
});

describe('identity-sync: no-clobber on convergence (absence ≠ delete)', () => {
  it('A has a trip, B is empty — bidirectional exchange must NOT wipe A\'s trip', async () => {
    const dbA = new MemoryLocalDb();
    const dbB = new MemoryLocalDb();
    await ensureSchema(dbA);
    await ensureSchema(dbB);

    // Seed A with a trip BEFORE creating the sync (so seedIdentityDoc picks it up).
    const trip = makeTrip({ id: 't3', name: 'Kyoto' });
    await dbA.insert(TRIPS_TABLE, trip as LocalDbRecord);

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    // Create syncs — seedIdentityDoc runs for each, seeding A's trip into docA
    // and nothing into docB.
    const syncA = await createIdentitySync({ db: dbA, doc: docA });
    const syncB = await createIdentitySync({ db: dbB, doc: docB });

    // Exchange state vectors BOTH directions: A → B and B → A.
    // B's empty state should NOT tombstone A's trip.
    exchange(docA, docB, /* bidirectional */ true);
    await tick();

    // A's trip must survive on both devices.
    const rowsA = await dbA.query<{ id: string; name: string }>(TRIPS_TABLE);
    const rowsB = await dbB.query<{ id: string; name: string }>(TRIPS_TABLE);

    expect(rowsA.some((r) => r.id === 't3' && r.name === 'Kyoto')).toBe(true);
    expect(rowsB.some((r) => r.id === 't3' && r.name === 'Kyoto')).toBe(true);

    syncA.destroy();
    syncB.destroy();
  });
});

describe('identity-sync: upsertRow emits no update when nothing changed', () => {
  it('calling onLocalUpsert twice with an identical row does not emit a second Y update', async () => {
    const dbA = new MemoryLocalDb();
    await ensureSchema(dbA);

    // Create sync with an EMPTY db — no seeding occurs, so the first upsert
    // is truly a new insertion (exercises the "create Y.Map" path) and the
    // second upsert finds identical values (exercises the no-op update path).
    const docA = new Y.Doc();
    const syncA = await createIdentitySync({ db: dbA, doc: docA });

    // Count update events fired on docA AFTER sync is wired up.
    let updateCount = 0;
    const counter = (): void => { updateCount++; };
    docA.on('update', counter);

    // Use a save row (not pre-seeded in dbA, so docA doesn't know it yet).
    const save = makeSave({ id: 'save_nodup' });

    // First upsert — row is new in the doc, so a Y update is emitted.
    const before = updateCount;
    syncA.onLocalUpsert(SAVES_TABLE, save);
    const afterFirst = updateCount;
    expect(afterFirst).toBeGreaterThan(before); // at least one update fired

    // Second upsert with identical data — all values match, so NO new Y update.
    const beforeSecond = updateCount;
    syncA.onLocalUpsert(SAVES_TABLE, save);
    await tick();
    expect(updateCount).toBe(beforeSecond); // no new update emitted

    docA.off('update', counter);
    syncA.destroy();
  });
});
