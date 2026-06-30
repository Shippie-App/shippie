/**
 * projectDocToDb — reconcile a shared trip Y.Doc into the local SQLite-like
 * local-db so that the rest of the UI reads shared trips through the same
 * query path as local-only trips.
 *
 * The projector is the SINGLE WRITER for shared trips: component handlers
 * apply mutations to the Y.Doc only, and the projector writes them back into
 * local-db. This avoids double-inserts (the handler does NOT also write
 * directly when a trip is shared).
 *
 * On `doc.on('update')` (and once immediately):
 *  - Create the trip + trip_days + trip_cities rows from doc meta if absent
 *    (this is what makes the join-by-code flow materialise a new local trip).
 *  - Upsert itinerary items present in the doc (not tombstoned).
 *  - Delete items that are tombstoned/absent in the doc but present locally.
 *  - Same for expenses.
 *
 * Returns an unsubscribe function.
 */
import * as Y from 'yjs';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { LocalDbRecord } from '@shippie/local-runtime-contract';
import {
  TRIPS_TABLE, TRIP_DAYS_TABLE, TRIP_CITIES_TABLE,
  ITINERARY_ITEMS_TABLE, EXPENSES_TABLE,
} from '../db/schema.ts';
import { ensureSchema } from '../db/queries.ts';
import {
  readMeta, readDays, readCities, readItems, readExpenses,
} from './trip-doc.ts';

type RowOf<T> = T & LocalDbRecord;
const asRow = <T>(value: T): RowOf<T> => value as RowOf<T>;

export interface ProjectOptions {
  /**
   * The share code so the projected trip can persist it (lets a joining
   * peer's locally-created trip re-bind on next open). Optional.
   */
  shareCode?: string;
  /** Called after each reconcile pass completes — UI refresh hook. */
  onReconciled?: () => void;
}

export function projectDocToDb(
  db: ShippieLocalDb,
  tripId: string,
  doc: Y.Doc,
  options: ProjectOptions = {},
): () => void {
  let running = false;
  let queued = false;

  async function reconcileOnce(): Promise<void> {
    await ensureSchema(db);
    const now = new Date().toISOString();

    // --- Trip (create if absent) — materialises a joined trip ---
    const meta = readMeta(doc);
    const existingTrip = await db.query<RowOf<{ id: string }>>(
      TRIPS_TABLE, { where: { id: tripId }, limit: 1 },
    );
    if (existingTrip.length === 0 && meta.name) {
      await db.insert(TRIPS_TABLE, asRow({
        id: tripId,
        name: meta.name,
        date_from: meta.date_from,
        date_to: meta.date_to,
        share_code: options.shareCode ?? null,
        traveller_count: null,
        home_currency: meta.home_currency,
        created_at: now,
        updated_at: now,
      }));
    }

    // --- Days (insert any missing; keyed on id) ---
    const docDays = readDays(doc).filter((d) => d.trip_id === tripId);
    if (docDays.length > 0) {
      const localDays = await db.query<RowOf<{ id: string }>>(
        TRIP_DAYS_TABLE, { where: { trip_id: tripId } },
      );
      const localDayIds = new Set(localDays.map((r) => r.id));
      for (const day of docDays) {
        if (!localDayIds.has(day.id)) {
          await db.insert(TRIP_DAYS_TABLE, asRow({
            id: day.id,
            trip_id: day.trip_id,
            day_number: day.day_number,
            date: day.date,
            city_name: day.city_name,
            city_colour: day.city_colour,
            notes: day.notes,
            updated_at: now,
          }));
        }
      }
    }

    // --- Cities (insert any missing; keyed on id) ---
    const docCities = readCities(doc).filter((c) => c.trip_id === tripId);
    if (docCities.length > 0) {
      const localCities = await db.query<RowOf<{ id: string }>>(
        TRIP_CITIES_TABLE, { where: { trip_id: tripId } },
      );
      const localCityIds = new Set(localCities.map((r) => r.id));
      for (const city of docCities) {
        if (!localCityIds.has(city.id)) {
          await db.insert(TRIP_CITIES_TABLE, asRow({
            id: city.id,
            trip_id: city.trip_id,
            city_id: city.city_id,
            city_name: city.city_name,
            city_colour: city.city_colour,
            sort_order: city.sort_order,
          }));
        }
      }
    }

    // --- Items (upsert present, delete absent) ---
    const docItems = readItems(doc).filter((i) => i.trip_id === tripId);
    const docItemIds = new Set(docItems.map((i) => i.id));
    const localItems = await db.query<RowOf<{ id: string; trip_id: string }>>(
      ITINERARY_ITEMS_TABLE, { where: { trip_id: tripId } },
    );
    const localItemIds = new Set(localItems.map((r) => r.id));

    for (const item of docItems) {
      if (localItemIds.has(item.id)) {
        await db.update<RowOf<Record<string, unknown>>>(
          ITINERARY_ITEMS_TABLE, item.id,
          asRow({
            time_of_day: item.time_of_day,
            category: item.category,
            name: item.name,
            note: item.note,
            from_save: item.from_save,
            sort_order: item.sort_order,
            updated_at: now,
          }),
        );
      } else {
        await db.insert(ITINERARY_ITEMS_TABLE, asRow({
          id: item.id,
          trip_id: item.trip_id,
          day_id: item.day_id,
          save_id: item.save_id,
          time_of_day: item.time_of_day,
          category: item.category,
          name: item.name,
          note: item.note,
          from_save: item.from_save,
          sort_order: item.sort_order,
          created_at: now,
          updated_at: now,
        }));
      }
    }
    for (const local of localItems) {
      if (!docItemIds.has(local.id)) {
        await db.delete(ITINERARY_ITEMS_TABLE, local.id);
      }
    }

    // --- Expenses (upsert present, delete absent) ---
    const docExpenses = readExpenses(doc).filter((e) => e.trip_id === tripId);
    const docExpenseIds = new Set(docExpenses.map((e) => e.id));
    const localExpenses = await db.query<RowOf<{ id: string; trip_id: string }>>(
      EXPENSES_TABLE, { where: { trip_id: tripId } },
    );
    const localExpenseIds = new Set(localExpenses.map((r) => r.id));

    for (const exp of docExpenses) {
      if (localExpenseIds.has(exp.id)) {
        await db.update<RowOf<Record<string, unknown>>>(
          EXPENSES_TABLE, exp.id,
          asRow({
            amount_local: exp.amount_local,
            currency: exp.currency,
            amount_home: exp.amount_home,
            exchange_rate: exp.exchange_rate,
            description: exp.description,
            category: exp.category,
            paid_by: exp.paid_by,
            split: exp.split,
            split_among: exp.split_among,
            updated_at: now,
          }),
        );
      } else {
        await db.insert(EXPENSES_TABLE, asRow({
          id: exp.id,
          trip_id: exp.trip_id,
          day_id: exp.day_id,
          amount_local: exp.amount_local,
          currency: exp.currency,
          amount_home: exp.amount_home,
          exchange_rate: exp.exchange_rate,
          rate_timestamp: null,
          description: exp.description,
          category: exp.category,
          paid_by: exp.paid_by,
          split: exp.split,
          split_among: exp.split_among,
          created_at: now,
          updated_at: now,
        }));
      }
    }
    for (const local of localExpenses) {
      if (!docExpenseIds.has(local.id)) {
        await db.delete(EXPENSES_TABLE, local.id);
      }
    }
  }

  /**
   * Serialise reconcile passes. If an update fires while one is running,
   * coalesce a single follow-up so we never lose the latest doc state.
   */
  async function reconcile(): Promise<void> {
    if (running) { queued = true; return; }
    running = true;
    try {
      do {
        queued = false;
        await reconcileOnce();
      } while (queued);
      options.onReconciled?.();
    } finally {
      running = false;
    }
  }

  const handler = (): void => {
    reconcile().catch(console.error);
  };

  doc.on('update', handler);

  // Run once immediately so the current doc state is projected.
  reconcile().catch(console.error);

  return () => {
    doc.off('update', handler);
  };
}
