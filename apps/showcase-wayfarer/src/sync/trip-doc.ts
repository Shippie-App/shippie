/**
 * The wayfarer Trip Y.Doc shape for shared trips.
 *
 * Doc shape:
 *  - `meta` (Y.Map): name, date_from, date_to, home_currency
 *  - `days` (Y.Array<Y.Map>): the trip's day rows (so a joining peer can
 *    rebuild the timeline locally)
 *  - `cities` (Y.Array<Y.Map>): the trip's city rows (for the city pills)
 *  - `items` (Y.Array<Y.Map>): itinerary items
 *  - `expenses` (Y.Array<Y.Map>): expense rows
 *
 * All helper functions are transactional. Deletions use a tombstone
 * approach — we store a `deleted` flag on the Y.Map rather than removing
 * entries (removes in Y.Array are hard to reconcile at exact index).
 * The projector filters out deleted entries when writing to local-db.
 */
import * as Y from 'yjs';
import type {
  TripRow, ItineraryItemRow, ExpenseRow, TripDayRow, TripCityRow,
} from '../db/schema.ts';

export const META_KEY = 'meta';
export const DAYS_KEY = 'days';
export const CITIES_KEY = 'cities';
export const ITEMS_KEY = 'items';
export const EXPENSES_KEY = 'expenses';

// ---- Shared types ----

export interface SharedMeta {
  name: string;
  date_from: string | null;
  date_to: string | null;
  home_currency: string | null;
}

export interface SharedItem {
  id: string;
  trip_id: string;
  day_id: string;
  save_id: string | null;
  time_of_day: string | null;
  category: string | null;
  name: string;
  note: string | null;
  from_save: number;
  sort_order: number | null;
  deleted?: boolean;
}

export interface SharedExpense {
  id: string;
  trip_id: string;
  day_id: string | null;
  amount_local: number;
  currency: string;
  amount_home: number | null;
  exchange_rate: number | null;
  description: string | null;
  category: string | null;
  paid_by: string | null;
  split: number | null;
  split_among: string | null;
  deleted?: boolean;
}

export interface SharedDay {
  id: string;
  trip_id: string;
  day_number: number;
  date: string | null;
  city_name: string | null;
  city_colour: string | null;
  notes: string | null;
}

export interface SharedCity {
  id: string;
  trip_id: string;
  city_id: string;
  city_name: string;
  city_colour: string;
  sort_order: number | null;
}

// ---- Init ----

/**
 * Populate the doc with the local trip's current state.
 * Idempotent — only sets keys if they are not yet present.
 *
 * `days` and `cities` are optional so existing call-sites/tests that only
 * pass items + expenses keep working; the sharing flow passes all of them.
 */
export function initTripDoc(
  doc: Y.Doc,
  trip: TripRow,
  daysOrItems: TripDayRow[] | ItineraryItemRow[],
  itemsOrExpenses: ItineraryItemRow[] | ExpenseRow[],
  expensesArg?: ExpenseRow[],
  cities?: TripCityRow[],
): void {
  // Backwards-compatible overload resolution:
  //  - 3-arg form: initTripDoc(doc, trip, items, expenses)
  //  - 5/6-arg form: initTripDoc(doc, trip, days, items, expenses, cities?)
  let days: TripDayRow[];
  let items: ItineraryItemRow[];
  let expenses: ExpenseRow[];
  if (expensesArg === undefined) {
    days = [];
    items = daysOrItems as ItineraryItemRow[];
    expenses = itemsOrExpenses as ExpenseRow[];
  } else {
    days = daysOrItems as TripDayRow[];
    items = itemsOrExpenses as ItineraryItemRow[];
    expenses = expensesArg;
  }

  doc.transact(() => {
    const meta = doc.getMap<unknown>(META_KEY);
    if (!meta.has('name')) meta.set('name', trip.name);
    if (!meta.has('date_from')) meta.set('date_from', trip.date_from ?? null);
    if (!meta.has('date_to')) meta.set('date_to', trip.date_to ?? null);
    if (!meta.has('home_currency')) meta.set('home_currency', trip.home_currency ?? null);
    if (!meta.has('trip_id')) meta.set('trip_id', trip.id);
  });

  const yDays = doc.getArray<Y.Map<unknown>>(DAYS_KEY);
  if (yDays.length === 0 && days.length > 0) {
    doc.transact(() => {
      for (const day of days) {
        const m = new Y.Map<unknown>();
        m.set('id', day.id);
        m.set('trip_id', day.trip_id);
        m.set('day_number', day.day_number);
        m.set('date', day.date ?? null);
        m.set('city_name', day.city_name ?? null);
        m.set('city_colour', day.city_colour ?? null);
        m.set('notes', day.notes ?? null);
        yDays.push([m]);
      }
    });
  }

  const yCities = doc.getArray<Y.Map<unknown>>(CITIES_KEY);
  if (yCities.length === 0 && cities && cities.length > 0) {
    doc.transact(() => {
      for (const city of cities) {
        const m = new Y.Map<unknown>();
        m.set('id', city.id);
        m.set('trip_id', city.trip_id);
        m.set('city_id', city.city_id);
        m.set('city_name', city.city_name);
        m.set('city_colour', city.city_colour);
        m.set('sort_order', city.sort_order ?? null);
        yCities.push([m]);
      }
    });
  }

  const yItems = doc.getArray<Y.Map<unknown>>(ITEMS_KEY);
  if (yItems.length === 0 && items.length > 0) {
    doc.transact(() => {
      for (const item of items) {
        const m = new Y.Map<unknown>();
        m.set('id', item.id);
        m.set('trip_id', item.trip_id);
        m.set('day_id', item.day_id);
        m.set('save_id', item.save_id ?? null);
        m.set('time_of_day', item.time_of_day ?? null);
        m.set('category', item.category ?? null);
        m.set('name', item.name);
        m.set('note', item.note ?? null);
        m.set('from_save', item.from_save);
        m.set('sort_order', item.sort_order ?? null);
        m.set('deleted', false);
        yItems.push([m]);
      }
    });
  }

  const yExpenses = doc.getArray<Y.Map<unknown>>(EXPENSES_KEY);
  if (yExpenses.length === 0 && expenses.length > 0) {
    doc.transact(() => {
      for (const exp of expenses) {
        const m = new Y.Map<unknown>();
        m.set('id', exp.id);
        m.set('trip_id', exp.trip_id);
        m.set('day_id', exp.day_id ?? null);
        m.set('amount_local', exp.amount_local);
        m.set('currency', exp.currency);
        m.set('amount_home', exp.amount_home ?? null);
        m.set('exchange_rate', exp.exchange_rate ?? null);
        m.set('description', exp.description ?? null);
        m.set('category', exp.category ?? null);
        m.set('paid_by', exp.paid_by ?? null);
        m.set('split', exp.split ?? null);
        m.set('split_among', exp.split_among ?? null);
        m.set('deleted', false);
        yExpenses.push([m]);
      }
    });
  }
}

// ---- Mutation helpers ----

export function applyAddItem(doc: Y.Doc, item: ItineraryItemRow): void {
  const yItems = doc.getArray<Y.Map<unknown>>(ITEMS_KEY);
  // Check for existing entry with same id (idempotent)
  for (const m of yItems) {
    if (m.get('id') === item.id) return;
  }
  doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set('id', item.id);
    m.set('trip_id', item.trip_id);
    m.set('day_id', item.day_id);
    m.set('save_id', item.save_id ?? null);
    m.set('time_of_day', item.time_of_day ?? null);
    m.set('category', item.category ?? null);
    m.set('name', item.name);
    m.set('note', item.note ?? null);
    m.set('from_save', item.from_save);
    m.set('sort_order', item.sort_order ?? null);
    m.set('deleted', false);
    yItems.push([m]);
  });
}

export function applyRemoveItem(doc: Y.Doc, id: string): void {
  const yItems = doc.getArray<Y.Map<unknown>>(ITEMS_KEY);
  for (const m of yItems) {
    if (m.get('id') === id) {
      m.set('deleted', true);
      return;
    }
  }
}

export function applyAddExpense(doc: Y.Doc, exp: ExpenseRow): void {
  const yExpenses = doc.getArray<Y.Map<unknown>>(EXPENSES_KEY);
  for (const m of yExpenses) {
    if (m.get('id') === exp.id) return;
  }
  doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set('id', exp.id);
    m.set('trip_id', exp.trip_id);
    m.set('day_id', exp.day_id ?? null);
    m.set('amount_local', exp.amount_local);
    m.set('currency', exp.currency);
    m.set('amount_home', exp.amount_home ?? null);
    m.set('exchange_rate', exp.exchange_rate ?? null);
    m.set('description', exp.description ?? null);
    m.set('category', exp.category ?? null);
    m.set('paid_by', exp.paid_by ?? null);
    m.set('split', exp.split ?? null);
    m.set('split_among', exp.split_among ?? null);
    m.set('deleted', false);
    yExpenses.push([m]);
  });
}

// ---- Read helpers ----

export function readMeta(doc: Y.Doc): SharedMeta {
  const meta = doc.getMap<unknown>(META_KEY);
  return {
    name: String(meta.get('name') ?? ''),
    date_from: (meta.get('date_from') as string | null) ?? null,
    date_to: (meta.get('date_to') as string | null) ?? null,
    home_currency: (meta.get('home_currency') as string | null) ?? null,
  };
}

/** The originating trip id, stamped into meta by initTripDoc. */
export function readTripId(doc: Y.Doc): string | null {
  const meta = doc.getMap<unknown>(META_KEY);
  const id = meta.get('trip_id');
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function readDays(doc: Y.Doc): SharedDay[] {
  const yDays = doc.getArray<Y.Map<unknown>>(DAYS_KEY);
  const out: SharedDay[] = [];
  for (const m of yDays) {
    out.push({
      id: String(m.get('id') ?? ''),
      trip_id: String(m.get('trip_id') ?? ''),
      day_number: Number(m.get('day_number') ?? 0),
      date: (m.get('date') as string | null) ?? null,
      city_name: (m.get('city_name') as string | null) ?? null,
      city_colour: (m.get('city_colour') as string | null) ?? null,
      notes: (m.get('notes') as string | null) ?? null,
    });
  }
  return out;
}

export function readCities(doc: Y.Doc): SharedCity[] {
  const yCities = doc.getArray<Y.Map<unknown>>(CITIES_KEY);
  const out: SharedCity[] = [];
  for (const m of yCities) {
    out.push({
      id: String(m.get('id') ?? ''),
      trip_id: String(m.get('trip_id') ?? ''),
      city_id: String(m.get('city_id') ?? ''),
      city_name: String(m.get('city_name') ?? ''),
      city_colour: String(m.get('city_colour') ?? ''),
      sort_order: (m.get('sort_order') as number | null) ?? null,
    });
  }
  return out;
}

export function readItems(doc: Y.Doc): SharedItem[] {
  const yItems = doc.getArray<Y.Map<unknown>>(ITEMS_KEY);
  const out: SharedItem[] = [];
  for (const m of yItems) {
    if (m.get('deleted')) continue;
    out.push({
      id: String(m.get('id') ?? ''),
      trip_id: String(m.get('trip_id') ?? ''),
      day_id: String(m.get('day_id') ?? ''),
      save_id: (m.get('save_id') as string | null) ?? null,
      time_of_day: (m.get('time_of_day') as string | null) ?? null,
      category: (m.get('category') as string | null) ?? null,
      name: String(m.get('name') ?? ''),
      note: (m.get('note') as string | null) ?? null,
      from_save: Number(m.get('from_save') ?? 0),
      sort_order: (m.get('sort_order') as number | null) ?? null,
    });
  }
  return out;
}

export function readExpenses(doc: Y.Doc): SharedExpense[] {
  const yExpenses = doc.getArray<Y.Map<unknown>>(EXPENSES_KEY);
  const out: SharedExpense[] = [];
  for (const m of yExpenses) {
    if (m.get('deleted')) continue;
    out.push({
      id: String(m.get('id') ?? ''),
      trip_id: String(m.get('trip_id') ?? ''),
      day_id: (m.get('day_id') as string | null) ?? null,
      amount_local: Number(m.get('amount_local') ?? 0),
      currency: String(m.get('currency') ?? ''),
      amount_home: (m.get('amount_home') as number | null) ?? null,
      exchange_rate: (m.get('exchange_rate') as number | null) ?? null,
      description: (m.get('description') as string | null) ?? null,
      category: (m.get('category') as string | null) ?? null,
      paid_by: (m.get('paid_by') as string | null) ?? null,
      split: (m.get('split') as number | null) ?? null,
      split_among: (m.get('split_among') as string | null) ?? null,
    });
  }
  return out;
}
