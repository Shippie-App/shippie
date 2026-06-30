import { describe, expect, it } from 'bun:test';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, createTrip, upsertCity, listTrips } from '../db/queries.ts';
import { wrapDbWithBackupNotify } from './db-proxy.ts';
import { TRIPS_TABLE, CITIES_TABLE } from '../db/schema.ts';

describe('wrapDbWithBackupNotify', () => {
  it('notifies on a write to a backup table', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    let count = 0;
    const db = wrapDbWithBackupNotify(raw, () => { count++; });
    await createTrip(db, { name: 'A', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    expect(count).toBeGreaterThan(0);
  });

  it('does NOT notify on a write to cities (regenerable)', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    let count = 0;
    const db = wrapDbWithBackupNotify(raw, () => { count++; });
    await upsertCity(db, { name: 'Tokyo', country: 'Japan', colour: '#c00', guide_json: '{}' });
    expect(count).toBe(0);
  });

  it('reads pass through unchanged', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    await createTrip(raw, { name: 'A', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    let count = 0;
    const db = wrapDbWithBackupNotify(raw, () => { count++; });
    const trips = await listTrips(db);
    expect(trips).toHaveLength(1);
    expect(count).toBe(0);
  });

  // ---- onWrite callback tests ----

  it('onWrite fires with (method, table, args) after insert to a backup table', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    const calls: Array<{ method: string; table: string; args: unknown[] }> = [];
    const db = wrapDbWithBackupNotify(raw, () => {}, (method, table, args) => {
      calls.push({ method, table, args });
    });
    await createTrip(db, { name: 'B', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    expect(calls.length).toBeGreaterThan(0);
    // The first write is an insert/save into the trips table
    const tripCall = calls.find((c) => c.table === TRIPS_TABLE);
    expect(tripCall).toBeDefined();
    expect(['insert', 'update', 'delete', 'save']).toContain(tripCall!.method);
    expect(tripCall!.args[0]).toBe(TRIPS_TABLE);
  });

  it('onWrite does NOT fire for writes to cities (excluded from backup)', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    const calls: Array<{ method: string; table: string }> = [];
    const db = wrapDbWithBackupNotify(raw, () => {}, (method, table) => {
      calls.push({ method, table });
    });
    await upsertCity(db, { name: 'Paris', country: 'France', colour: '#abc', guide_json: '{}' });
    expect(calls.find((c) => c.table === CITIES_TABLE)).toBeUndefined();
  });

  it('omitting onWrite (2-arg call) still works and notify still fires', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    let count = 0;
    // Deliberately 2-arg — must not throw
    const db = wrapDbWithBackupNotify(raw, () => { count++; });
    await createTrip(db, { name: 'C', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    expect(count).toBeGreaterThan(0);
  });

  it('notify fires even when onWrite is provided', async () => {
    const raw = new MemoryLocalDb();
    await ensureSchema(raw);
    let notifyCount = 0;
    let writeCount = 0;
    const db = wrapDbWithBackupNotify(
      raw,
      () => { notifyCount++; },
      () => { writeCount++; },
    );
    await createTrip(db, { name: 'D', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    expect(notifyCount).toBeGreaterThan(0);
    expect(writeCount).toBeGreaterThan(0);
  });
});
