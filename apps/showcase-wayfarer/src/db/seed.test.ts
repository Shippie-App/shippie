import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});
import { MemoryLocalDb } from './runtime.ts';
import { ensureSchema, listCities, upsertCity, getPassport } from './queries.ts';
import { seedIfEmpty } from './seed.ts';
import { SEED_CITIES } from '../data/seed-guides.ts';

describe('seedIfEmpty', () => {
  it('inserts all default cities on a fresh db', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await seedIfEmpty(db);
    const cities = await listCities(db);
    expect(cities.length).toBe(SEED_CITIES.length);
  });

  it('tops up missing cities on an existing db without duplicating existing ones', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    // Pre-insert Tokyo manually
    await upsertCity(db, {
      id: 'city_tokyo',
      name: 'Tokyo',
      country: 'Japan',
      colour: '#2d3a8c',
      tagline: 'Order inside the chaos.',
      guide_json: null,
    });
    await seedIfEmpty(db);
    const cities = await listCities(db);
    // Should have all SEED_CITIES, no Tokyo duplicate
    expect(cities.length).toBe(SEED_CITIES.length);
    const tokyoRows = cities.filter((c) => c.name.toLowerCase() === 'tokyo');
    expect(tokyoRows.length).toBe(1);
  });

  it('calling seedIfEmpty twice does not duplicate any city', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await seedIfEmpty(db);
    await seedIfEmpty(db);
    const cities = await listCities(db);
    expect(cities.length).toBe(SEED_CITIES.length);
  });

  it('does not create a passport without an explicit user choice', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await seedIfEmpty(db);
    const passport = await getPassport(db);
    expect(passport).toBeNull();
  });

  it('does not overwrite an existing passport', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const { setPassport } = await import('./queries.ts');
    await setPassport(db, { nationality_code: 'US', nationality_name: 'American', flag: '🇺🇸' });
    await seedIfEmpty(db);
    const passport = await getPassport(db);
    expect(passport?.nationality_code).toBe('US');
  });

  it('each seeded city has a guide_json and tagline', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await seedIfEmpty(db);
    const cities = await listCities(db);
    for (const city of cities) {
      expect(city.guide_json).toBeTruthy();
      expect(city.tagline).toBeTruthy();
    }
  });
});
