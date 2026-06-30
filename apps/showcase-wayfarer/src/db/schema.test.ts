import { describe, it, expect } from 'bun:test';
import {
  passportSchema, citiesSchema, savesSchema, tripsSchema,
  tripCitiesSchema, tripDaysSchema, itineraryItemsSchema,
  expensesSchema, exchangeRatesSchema,
  SAVES_TABLE, EXCHANGE_RATES_TABLE,
} from './schema.ts';

describe('schema', () => {
  it('every schema has an id primary key', () => {
    const schemas = [passportSchema, citiesSchema, savesSchema, tripsSchema,
      tripCitiesSchema, tripDaysSchema, itineraryItemsSchema, expensesSchema, exchangeRatesSchema];
    for (const s of schemas) {
      expect(s.id).toContain('primary key');
    }
  });

  it('saves schema has category required', () => {
    expect(savesSchema.category).toContain('not null');
  });

  it('exchange_rates schema has an id field (synthetic PK)', () => {
    expect(exchangeRatesSchema.id).toBeTruthy();
  });

  it('from_save in itinerary_items is integer (boolean)', () => {
    expect(itineraryItemsSchema.from_save).toBe('integer');
  });

  it('split in expenses is integer (boolean)', () => {
    expect(expensesSchema.split).toBe('integer');
  });

  it('rate in exchange_rates is real (money)', () => {
    expect(exchangeRatesSchema.rate).toContain('real');
  });

  it('SAVES_TABLE and EXCHANGE_RATES_TABLE are the right strings', () => {
    expect(SAVES_TABLE).toBe('saves');
    expect(EXCHANGE_RATES_TABLE).toBe('exchange_rates');
  });
});
