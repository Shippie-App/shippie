import { describe, expect, it } from 'bun:test';
import { MemoryLocalDb } from '../db/runtime.ts';
import {
  ensureSchema,
  createTrip,
  addSave,
  addExpense,
  setPassport,
  upsertCity,
  listTrips,
  listSaves,
} from '../db/queries.ts';
import { WayfarerBackupStore } from './store.ts';

describe('WayfarerBackupStore', () => {
  it('snapshots plans, restores on a fresh DB, and excludes cached city guides', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧', home_currency: 'GBP' });
    const trip = await createTrip(db, {
      name: 'Tokyo', date_from: '2026-09-01', date_to: '2026-09-07',
      share_code: null, traveller_count: 1, home_currency: 'GBP',
    });
    await addSave(db, {
      city_id: 'c1', city_name: 'Tokyo', city_colour: '#c00', category: 'food',
      name: 'Sushi', note: 'the good one', source: 'guide', in_trip_id: null,
    });
    await addExpense(db, {
      trip_id: trip.id, day_id: null, amount_local: 1200, currency: 'JPY', amount_home: 6.2,
      exchange_rate: 0.0052, rate_timestamp: null, description: 'lunch', category: 'Food',
      paid_by: null, split: 0, split_among: null,
    });
    await upsertCity(db, { name: 'Tokyo', country: 'Japan', colour: '#c00', guide_json: '{"big":"regenerable-guide"}' });

    const snap = await new WayfarerBackupStore(db).snapshot();
    // The big cached guide must NOT be in the backup.
    expect(new TextDecoder().decode(snap)).not.toContain('regenerable-guide');

    const fresh = new MemoryLocalDb();
    await ensureSchema(fresh);
    await new WayfarerBackupStore(fresh).restore(snap);

    const trips = await listTrips(fresh);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.name).toBe('Tokyo');
    const saves = await listSaves(fresh);
    expect(saves.some((s) => s.name === 'Sushi')).toBe(true);
  });

  it('restore replaces existing rows (idempotent)', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await createTrip(db, { name: 'A', date_from: null, date_to: null, share_code: null, traveller_count: 1, home_currency: null });
    const snap = await new WayfarerBackupStore(db).snapshot();
    // restoring twice yields exactly one trip
    await new WayfarerBackupStore(db).restore(snap);
    await new WayfarerBackupStore(db).restore(snap);
    expect(await listTrips(db)).toHaveLength(1);
  });
});
