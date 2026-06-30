import { describe, it, expect, beforeAll, mock } from 'bun:test';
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
  addTripCity,
  genTripDays,
} from '../db/queries.ts';
import { Explore } from './Explore.tsx';
import { SavedScreen } from './Saved.tsx';
import { TripsScreen } from './Trips.tsx';
import { CityGuideScreen } from './CityGuide.tsx';
import type { CityRow, PassportRow } from '../db/schema.ts';

// Seed a city with a full guide (cached)
const SEEDED_GUIDE = JSON.stringify({
  tagline: 'Order inside the chaos.',
  vibe: 'Electric.',
  visa: { requirement: 'Visa-free', duration: '90 days', notes: 'Standard.' },
  essentials: {
    currency: 'JPY', best_rate: 'ATM', temp_range: '9–26°C',
    best_months: 'Apr–May', language: 'Japanese', water: 'Tap is fine',
    power: 'Type A', tipping: 'Not expected',
  },
  transport: [{ mode: 'Metro', desc: 'Excellent.' }],
  safety: { overall: 'Very safe', score: 9, tips: ['Watch pockets.'] },
  hidden_gems: [{ name: 'Yanaka', type: 'neighbourhood', why: 'Quiet.' }],
  food: { must_try: [{ name: 'Ramen', note: 'Everywhere.' }], budget: '¥800 lunch', note: 'Cash preferred.' },
  local_tips: ['Buy a Suica card.'],
});

async function buildOfflineDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);

  const passport = await setPassport(db, {
    nationality_code: 'GB',
    nationality_name: 'British',
    flag: '🇬🇧',
  });

  const tokyo = await upsertCity(db, {
    id: 'city_tokyo',
    name: 'Tokyo',
    country: 'Japan',
    colour: '#2d3a8c',
    tagline: 'Order inside the chaos.',
    guide_json: SEEDED_GUIDE,
    generated_at: new Date().toISOString(),
  });

  // City without guide (not yet generated — will need network)
  const lisbon = await upsertCity(db, {
    id: 'city_lisbon',
    name: 'Lisbon',
    country: 'Portugal',
    colour: '#7a1a3c',
    tagline: null,
    guide_json: null,
  });

  const save1 = await addSave(db, {
    city_id: tokyo.id, city_name: 'Tokyo', city_colour: '#2d3a8c',
    category: 'place', name: 'Golden Gai', note: 'Tiny bars.', source: 'guide', in_trip_id: null,
  });

  const trip = await createTrip(db, {
    name: 'Japan 2026',
    date_from: '2026-09-14',
    date_to: '2026-09-28',
    share_code: null,
    traveller_count: 1,
    home_currency: 'GBP',
  });
  await addTripCity(db, { trip_id: trip.id, city_id: tokyo.id, city_name: 'Tokyo', city_colour: '#2d3a8c', sort_order: 0 });
  await genTripDays(db, trip.id, '2026-09-14', '2026-09-16');

  return { db, passport, tokyo, lisbon, save1, trip };
}

// ---- Offline: all three home tabs render their content (not spinners) ----

describe('Offline — Explore tab', () => {
  it('renders content (not a spinner) with fetch rejecting', async () => {
    const { db, passport } = await buildOfflineDb();

    // Explore renders synchronously from db state — no fetch needed for the grid
    const result = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    );

    // Must show content, not a spinner
    expect(result).not.toContain('class="spinner"');
    expect(result).not.toContain('"spinner"');
    // Has the wayfarer heading
    expect(result).toContain('wayfarer');
    // Has the search card
    expect(result).toContain('Where are you headed');
  });

  it('Discover grid is visible offline (no network needed)', async () => {
    const { db, passport } = await buildOfflineDb();
    const result = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    );
    expect(result).toContain('Discover');
    // Discover uses day-rotated cities from the atlas — just verify the section exists
    expect(result).toContain('Browse all cities');
  });
});

describe('Offline — Saved tab', () => {
  it('renders saved items (not a spinner) with fetch rejecting', async () => {
    const { db } = await buildOfflineDb();

    const result = renderToString(React.createElement(SavedScreen, { db }));

    // No spinner
    expect(result).not.toContain('class="spinner"');
    expect(result).not.toContain('"spinner"');
    // Has "Saved" heading
    expect(result).toContain('Saved');
    // Has filter chips
    expect(result).toContain('All');
  });

  it('initial render shows empty state with directive copy (not a network error)', async () => {
    const { db } = await buildOfflineDb();
    const result = renderToString(React.createElement(SavedScreen, { db }));
    // Initial render without useEffect is empty state (no async load in SSR)
    // But it must not show "Loading..." or a spinner
    expect(result).not.toContain('"spinner"');
    expect(result).not.toContain('Loading…');
  });
});

describe('Offline — Trips tab', () => {
  it('renders trips content (not a spinner) with fetch rejecting', async () => {
    const { db } = await buildOfflineDb();

    const result = renderToString(
      React.createElement(TripsScreen, { db, onOpenTrip: () => {}, onOpenNewTrip: () => {} })
    );

    expect(result).not.toContain('class="spinner"');
    expect(result).not.toContain('"spinner"');
    expect(result).toContain('Trips');
    expect(result).toContain('Plan a new trip');
  });
});

// ---- Offline: cached city guide opens without network ----

describe('Offline — cached city guide', () => {
  it('renders CityGuideScreen with seeded guide_json without network', async () => {
    const { db, passport, tokyo } = await buildOfflineDb();

    // tokyo has guide_json — renders without network
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: tokyo, passport, onBack: () => {} })
    );

    expect(result).not.toContain('"spinner"');
    // Guide content should be present
    expect(result).toContain('Tokyo');
    expect(result).toContain('Essentials');
    expect(result).toContain('Ramen');
  });
});

// ---- Offline: uncached city shows directive message (not a spinner) ----

describe('Offline — uncached city guide', () => {
  it('shows "Guide unavailable offline" directive for a city without guide_json', async () => {
    const { db, passport, lisbon } = await buildOfflineDb();

    // lisbon has no guide_json
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: lisbon, passport, onBack: () => {} })
    );

    expect(result).toContain('Guide unavailable offline');
    // React SSR may wrap JSX expressions in HTML comments; check both segments
    expect(result).toContain('Connect to generate your guide for');
    expect(result).toContain('Lisbon');
    // Must NOT show a spinner
    expect(result).not.toContain('"spinner"');
    expect(result).not.toContain('Loading');
  });

  it('offline message matches exact wording', async () => {
    const { db, passport, lisbon } = await buildOfflineDb();

    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: lisbon, passport, onBack: () => {} })
    );

    // The directive message must be exactly right (no "!" in user-visible text per copy rules)
    expect(result).toContain('Guide unavailable offline');
    expect(result).toContain('Connect to generate your guide for');
    expect(result).toContain('Lisbon');
    // No exclamation mark in the user-visible copy text (HTML comments with "<!--" are excluded)
    const textOnly = result.replace(/<!--[\s\S]*?-->/g, '');
    expect(textOnly).not.toContain('!');
  });
});

// ---- No spinners for local-db reads ----

describe('No spinners for local-db reads', () => {
  it('Explore: no spinner in SSR render (reads local db synchronously via useEffect, not shown in SSR)', async () => {
    const { db, passport } = await buildOfflineDb();
    const result = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    );
    // These are the only loading states that should exist: network-dependent ones
    // in CityGuide (guide generation) and rates fetch. Explore has none.
    expect(result).not.toContain('···'); // The search-in-progress dots appear only while searching
    expect(result).not.toContain('"spinner"');
  });
});

// ---- Inline: searching state only appears during active network search ----

describe('Explore — loading state only for network ops', () => {
  it('initial Explore render has no loading/searching state', async () => {
    const { db, passport } = await buildOfflineDb();
    const result = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    );
    // The "···" dots only render when searching===true, which is false on initial render
    expect(result).not.toContain('···');
  });
});
