import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryLocalDb } from '../db/runtime.ts';
import {
  ensureSchema,
  setPassport,
  upsertCity,
  addSave,
  createTrip,
  listCities,
  listSaves,
  listTrips,
  clearAllData,
  getPassportPreferences,
  setPassportPreferences,
} from '../db/queries.ts';
import { PassportSheet } from './PassportSheet.tsx';

async function buildDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);
  return db;
}

async function buildSeededDb() {
  const db = await buildDb();
  const passport = await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
  await upsertCity(db, { id: 'city_1', name: 'Tokyo', country: 'Japan', colour: '#2d3a8c', tagline: null });
  await addSave(db, { city_id: 'city_1', city_name: 'Tokyo', city_colour: '#2d3a8c', category: 'place', name: 'Golden Gai', note: null, source: null, in_trip_id: null });
  await createTrip(db, { name: 'Japan 2026', date_from: '2026-09-14', date_to: '2026-09-28', share_code: null, traveller_count: 1, home_currency: 'GBP' });
  return { db, passport };
}

// ---- PassportSheet component render tests ----

describe('PassportSheet — settings surface', () => {
  it('is a React function component', () => {
    expect(typeof PassportSheet).toBe('function');
  });

  it('renders "Passport & settings" heading in settings view', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('Passport');
    expect(result).toContain('settings');
  });

  it('renders change-nationality-btn', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="change-nationality-btn"');
  });

  it('renders home-currency-select', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="home-currency-select"');
  });

  it('renders export-btn', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="export-btn"');
    expect(result).toContain('Export all data');
  });

  it('renders import-btn', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="import-btn"');
    expect(result).toContain('Import data');
  });

  it('renders clear-btn (first tap) by default', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="clear-btn"');
    expect(result).toContain('Clear all data');
  });

  it('does NOT show clear-confirm-panel on initial render (requires 2 taps)', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).not.toContain('data-testid="clear-confirm-panel"');
    expect(result).not.toContain('cannot be undone');
  });

  it('renders "built on Shippie" attribution text', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('built on Shippie');
    expect(result).toContain('local-first');
  });

  it('drag handle (#d2cdc6) is present', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('#d2cdc6');
  });

  it('sheet background is #f0ede8', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('#f0ede8');
  });

  it('wf-up animation on sheet', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('wf-up');
  });
});

// ---- Passport preferences UI ----

describe('PassportSheet — interests chip grid', () => {
  it('renders the interests chip grid', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('data-testid="interests-chip-grid"');
  });

  it('renders all 10 interest chips', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    const interests = ['food', 'history', 'nightlife', 'nature', 'art', 'markets', 'coffee', 'architecture', 'music', 'outdoors'];
    for (const slug of interests) {
      expect(result).toContain(`data-testid="interest-chip-${slug}"`);
    }
  });

  it('renders "What do you love when you travel?" label', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    expect(result).toContain('What do you love when you travel');
  });

  it('chip has amber (#c47a0a) background when interest is selected in preferences', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const passport = await setPassport(db, {
      nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧',
      home_currency: 'GBP', preferences: 'food,coffee',
    });
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    // The amber chip background should appear (for the active interests)
    expect(result).toContain('#c47a0a');
  });

  it('chips have min-height 44px for touch targets', async () => {
    const { db, passport } = await buildSeededDb();
    const result = renderToString(
      React.createElement(PassportSheet, {
        db,
        passport,
        currentCode: 'GB',
        onSelect: () => {},
        onClose: () => {},
      })
    );
    // React serialises camelCase style props to hyphenated CSS in renderToString
    expect(result).toContain('min-height:44px');
  });
});

// ---- Passport preferences queries ----

describe('getPassportPreferences / setPassportPreferences', () => {
  it('returns [] when no passport exists', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const prefs = await getPassportPreferences(db);
    expect(prefs).toEqual([]);
  });

  it('returns [] when passport has no preferences set', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    const prefs = await getPassportPreferences(db);
    expect(prefs).toEqual([]);
  });

  it('round-trips preferences via setPassportPreferences + getPassportPreferences', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    await setPassportPreferences(db, ['food', 'coffee', 'history']);
    const prefs = await getPassportPreferences(db);
    expect(prefs).toEqual(['food', 'coffee', 'history']);
  });

  it('overwrites previous preferences on second call', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    await setPassportPreferences(db, ['food', 'coffee']);
    await setPassportPreferences(db, ['nightlife', 'art']);
    const prefs = await getPassportPreferences(db);
    expect(prefs).toEqual(['nightlife', 'art']);
  });

  it('stores as comma-joined string on the passport row', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    const updated = await setPassportPreferences(db, ['markets', 'outdoors']);
    expect(updated.preferences).toBe('markets,outdoors');
  });

  it('handles empty array — clears preferences', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    await setPassportPreferences(db, ['food']);
    await setPassportPreferences(db, []);
    const prefs = await getPassportPreferences(db);
    expect(prefs).toEqual([]);
  });
});

// ---- clearAllData tests ----

describe('clearAllData', () => {
  it('empties all tables', async () => {
    const { db } = await buildSeededDb();

    // Confirm seeded data exists
    expect(await listCities(db)).toHaveLength(1);
    expect(await listSaves(db)).toHaveLength(1);
    expect(await listTrips(db)).toHaveLength(1);

    await clearAllData(db);

    // All tables should now be empty
    expect(await listCities(db)).toHaveLength(0);
    expect(await listSaves(db)).toHaveLength(0);
    expect(await listTrips(db)).toHaveLength(0);
  });

  it('is idempotent — clearing an already-empty db does not throw', async () => {
    const db = await buildDb();
    await expect(clearAllData(db)).resolves.toBeUndefined();
  });
});

// ---- "built on Shippie" presence check (main screens) ----
// The attribution text must NOT appear in main screen bodies.

import { Explore } from '../screens/Explore.tsx';
import { SavedScreen } from '../screens/Saved.tsx';
import { TripsScreen } from '../screens/Trips.tsx';

describe('"built on Shippie" not on main screens', () => {
  it('Explore screen body does not contain "built on Shippie"', async () => {
    const db = await buildDb();
    const passport = await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });
    const result = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    );
    expect(result).not.toContain('built on Shippie');
  });

  it('Saved screen body does not contain "built on Shippie"', async () => {
    const db = await buildDb();
    const result = renderToString(React.createElement(SavedScreen, { db }));
    expect(result).not.toContain('built on Shippie');
  });

  it('Trips screen body does not contain "built on Shippie"', async () => {
    const db = await buildDb();
    const result = renderToString(
      React.createElement(TripsScreen, { db, onOpenTrip: () => {}, onOpenNewTrip: () => {} })
    );
    expect(result).not.toContain('built on Shippie');
  });
});
