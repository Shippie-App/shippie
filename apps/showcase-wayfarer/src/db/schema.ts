import type { LocalDbSchema } from '@shippie/local-runtime-contract';

// Table name constants
export const PASSPORT_TABLE = 'passport';
export const CITIES_TABLE = 'cities';
export const SAVES_TABLE = 'saves';
export const TRIPS_TABLE = 'trips';
export const TRIP_CITIES_TABLE = 'trip_cities';
export const TRIP_DAYS_TABLE = 'trip_days';
export const ITINERARY_ITEMS_TABLE = 'itinerary_items';
export const EXPENSES_TABLE = 'expenses';
export const EXCHANGE_RATES_TABLE = 'exchange_rates';

// Schemas
export const passportSchema: LocalDbSchema = {
  id: 'text primary key',
  nationality_code: 'text not null',
  nationality_name: 'text not null',
  flag: 'text not null',
  home_currency: 'text',
  preferences: 'text',
  created_at: 'datetime',
  updated_at: 'datetime',
};

export const citiesSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  country: 'text not null',
  colour: 'text not null',
  tagline: 'text',
  vibe: 'text',
  guide_json: 'text',
  generated_at: 'datetime',
  updated_at: 'datetime',
};

export const savesSchema: LocalDbSchema = {
  id: 'text primary key',
  city_id: 'text',
  city_name: 'text not null',
  city_colour: 'text not null',
  category: 'text not null',
  name: 'text not null',
  note: 'text',
  source: 'text',
  in_trip_id: 'text',
  saved_at: 'datetime',
  updated_at: 'datetime',
};

export const tripsSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  date_from: 'text',
  date_to: 'text',
  share_code: 'text',
  traveller_count: 'integer',
  home_currency: 'text',
  // JSON array of fellow-traveller names (excludes the implicit "You"), e.g.
  // ["Sam","Alex"]. Drives who can be picked when splitting an expense.
  travellers: 'text',
  created_at: 'datetime',
  updated_at: 'datetime',
};

export const tripCitiesSchema: LocalDbSchema = {
  id: 'text primary key',
  trip_id: 'text not null',
  city_id: 'text not null',
  city_name: 'text not null',
  city_colour: 'text not null',
  sort_order: 'integer',
};

export const tripDaysSchema: LocalDbSchema = {
  id: 'text primary key',
  trip_id: 'text not null',
  day_number: 'integer not null',
  date: 'text',
  city_name: 'text',
  city_colour: 'text',
  notes: 'text',
  updated_at: 'datetime',
};

export const itineraryItemsSchema: LocalDbSchema = {
  id: 'text primary key',
  trip_id: 'text not null',
  day_id: 'text not null',
  save_id: 'text',
  time_of_day: 'text',
  category: 'text',
  name: 'text not null',
  note: 'text',
  from_save: 'integer',
  sort_order: 'integer',
  created_at: 'datetime',
  updated_at: 'datetime',
};

export const expensesSchema: LocalDbSchema = {
  id: 'text primary key',
  trip_id: 'text not null',
  day_id: 'text',
  amount_local: 'real not null',
  currency: 'text not null',
  amount_home: 'real',
  exchange_rate: 'real',
  rate_timestamp: 'datetime',
  description: 'text',
  category: 'text',
  paid_by: 'text',
  split: 'integer',
  // JSON array of the traveller names this expense is shared between (incl.
  // "You" when you're in it), e.g. ["You","Sam"]. Empty/absent = not split.
  split_among: 'text',
  created_at: 'datetime',
  updated_at: 'datetime',
};

export const exchangeRatesSchema: LocalDbSchema = {
  id: 'text primary key',
  from_currency: 'text not null',
  to_currency: 'text not null',
  rate: 'real not null',
  fetched_at: 'datetime',
};

// Row types
export type PassportRow = {
  id: string;
  nationality_code: string;
  nationality_name: string;
  flag: string;
  home_currency?: string | null;
  /** Comma-joined interest slugs, e.g. "food,coffee,history". Empty string or null = no preferences. */
  preferences?: string | null;
  created_at: string;
  updated_at: string;
};

export type CityRow = {
  id: string;
  name: string;
  country: string;
  colour: string;
  tagline?: string | null;
  vibe?: string | null;
  guide_json?: string | null;
  generated_at?: string | null;
  updated_at: string;
};

export type SaveRow = {
  id: string;
  city_id?: string | null;
  city_name: string;
  city_colour: string;
  category: 'place' | 'food' | 'tip' | 'experience' | 'neighbourhood';
  name: string;
  note?: string | null;
  source?: string | null;
  in_trip_id?: string | null;
  saved_at: string;
  updated_at: string;
};

export type TripRow = {
  id: string;
  name: string;
  date_from?: string | null;
  date_to?: string | null;
  share_code?: string | null;
  traveller_count?: number | null;
  home_currency?: string | null;
  /** JSON array of fellow-traveller names (excludes the implicit "You"). */
  travellers?: string | null;
  created_at: string;
  updated_at: string;
};

export type TripCityRow = {
  id: string;
  trip_id: string;
  city_id: string;
  city_name: string;
  city_colour: string;
  sort_order?: number | null;
};

export type TripDayRow = {
  id: string;
  trip_id: string;
  day_number: number;
  date?: string | null;
  city_name?: string | null;
  city_colour?: string | null;
  notes?: string | null;
  updated_at: string;
};

export type ItineraryItemRow = {
  id: string;
  trip_id: string;
  day_id: string;
  save_id?: string | null;
  time_of_day?: string | null;
  category?: string | null;
  name: string;
  note?: string | null;
  from_save: number;
  sort_order?: number | null;
  created_at: string;
  updated_at: string;
};

export type ExpenseRow = {
  id: string;
  trip_id: string;
  day_id?: string | null;
  amount_local: number;
  currency: string;
  amount_home?: number | null;
  exchange_rate?: number | null;
  rate_timestamp?: string | null;
  description?: string | null;
  category?: string | null;
  paid_by?: string | null;
  split?: number | null;
  /** JSON array of traveller names sharing this expense (incl. "You"). */
  split_among?: string | null;
  created_at: string;
  updated_at: string;
};

export type ExchangeRateRow = {
  id: string; // "${from}:${to}"
  from_currency: string;
  to_currency: string;
  rate: number;
  fetched_at: string;
};
