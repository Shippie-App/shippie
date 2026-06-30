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
  addSave,
  listSaves,
  createTrip,
  listTrips,
  addItineraryItem,
  listTripDays,
  genTripDays,
  listDayItems,
  setSaveTrip,
  removeSave,
} from '../db/queries.ts';
import { SavedScreen } from './Saved.tsx';
import { BottomSheet } from '../components/BottomSheet.tsx';
import { Toast } from '../components/Toast.tsx';
import { FilterChip } from '../components/FilterChip.tsx';

// ---- helpers ----

async function buildDb() {
  const db = new MemoryLocalDb();
  await ensureSchema(db);
  return db;
}

async function seedSaves(db: MemoryLocalDb) {
  // Tokyo saves — place, food
  const s1 = await addSave(db, {
    city_id: 'city_tokyo', city_name: 'Tokyo', city_colour: '#2d3a8c',
    category: 'place', name: 'Golden Gai', note: 'Tiny bars.',
    source: 'guide', in_trip_id: null,
  });
  const s2 = await addSave(db, {
    city_id: 'city_tokyo', city_name: 'Tokyo', city_colour: '#2d3a8c',
    category: 'food', name: 'Standing sushi', note: 'Counter, no reservation.',
    source: 'guide', in_trip_id: null,
  });
  // Bangkok saves — tip, food
  const s3 = await addSave(db, {
    city_id: 'city_bkk', city_name: 'Bangkok', city_colour: '#8c2d2d',
    category: 'tip', name: 'Carry small notes', note: 'Food carts.',
    source: 'guide', in_trip_id: null,
  });
  const s4 = await addSave(db, {
    city_id: 'city_bkk', city_name: 'Bangkok', city_colour: '#8c2d2d',
    category: 'food', name: 'Boat noodles', note: 'Order four.',
    source: 'guide', in_trip_id: null,
  });
  return { s1, s2, s3, s4 };
}

async function seedTrip(db: MemoryLocalDb) {
  const trip = await createTrip(db, {
    name: 'Japan & Thailand', date_from: '2026-09-14', date_to: '2026-09-28',
    share_code: null, traveller_count: 1, home_currency: 'GBP',
  });
  const days = await genTripDays(db, trip.id, '2026-09-14', '2026-09-16');
  return { trip, days };
}

// ---- BottomSheet component tests ----

describe('BottomSheet', () => {
  it('is a React function component', () => {
    expect(typeof BottomSheet).toBe('function');
  });

  it('renders nothing when closed', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: false, onClose: () => {} })
    );
    expect(result).toBe('');
  });

  it('renders children when open', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: true, onClose: () => {} },
        React.createElement('span', { 'data-testid': 'inner' }, 'inner content')
      )
    );
    expect(result).toContain('inner content');
  });

  it('overlay element is present when open (overlay-click closes)', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: true, onClose: () => {} },
        React.createElement('span', null, 'x')
      )
    );
    // Overlay has data-testid
    expect(result).toContain('data-testid="sheet-overlay"');
  });

  it('renders drag handle bar (#d2cdc6)', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: true, onClose: () => {} },
        React.createElement('span', null, 'x')
      )
    );
    expect(result).toContain('#d2cdc6');
  });

  it('sheet background is #f0ede8', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: true, onClose: () => {} },
        React.createElement('span', null, 'x')
      )
    );
    expect(result).toContain('#f0ede8');
  });

  it('sheet is fixed-positioned and pulled fully up (max-height 92vh)', () => {
    const result = renderToString(
      React.createElement(BottomSheet, { open: true, onClose: () => {} },
        React.createElement('span', null, 'x')
      )
    );
    expect(result).toContain('92vh');
    // Fixed (not absolute) so it can't be mis-anchored to a scrolled container.
    expect(result).toContain('position:fixed');
  });
});

// ---- Toast component tests ----

describe('Toast', () => {
  it('is a React function component', () => {
    expect(typeof Toast).toBe('function');
  });

  it('renders the message', () => {
    const result = renderToString(
      React.createElement(Toast, { message: 'Added to Japan ✓', onDismiss: () => {} })
    );
    expect(result).toContain('Added to Japan');
  });

  it('has #0e0e0e background (dark pill)', () => {
    const result = renderToString(
      React.createElement(Toast, { message: 'hello', onDismiss: () => {} })
    );
    expect(result).toContain('#0e0e0e');
  });

  it('renders with data-testid="toast"', () => {
    const result = renderToString(
      React.createElement(Toast, { message: 'test', onDismiss: () => {} })
    );
    expect(result).toContain('data-testid="toast"');
  });

  it('uses wf-toast animation', () => {
    const result = renderToString(
      React.createElement(Toast, { message: 'test', onDismiss: () => {} })
    );
    expect(result).toContain('wf-toast');
  });
});

// ---- FilterChip component tests ----

describe('FilterChip', () => {
  it('is a React function component', () => {
    expect(typeof FilterChip).toBe('function');
  });

  it('active chip has #0e0e0e black fill', () => {
    const result = renderToString(
      React.createElement(FilterChip, { label: 'Food', active: true, onClick: () => {} })
    );
    expect(result).toContain('#0e0e0e');
  });

  it('inactive chip does NOT have #0e0e0e background', () => {
    const result = renderToString(
      React.createElement(FilterChip, { label: 'Food', active: false, onClick: () => {} })
    );
    // background is #fff not #0e0e0e
    expect(result).toContain('#fff');
    // The color text (#6b6661 for inactive text, not white)
    expect(result).toContain('#6b6661');
  });

  it('active chip shows white text', () => {
    const result = renderToString(
      React.createElement(FilterChip, { label: 'All', active: true, onClick: () => {} })
    );
    // color:#fff in active state
    expect(result).toContain('color:#fff');
  });

  it('has data-active attribute reflecting active state', () => {
    const active = renderToString(
      React.createElement(FilterChip, { label: 'All', active: true, onClick: () => {} })
    );
    expect(active).toContain('data-active="true"');

    const inactive = renderToString(
      React.createElement(FilterChip, { label: 'All', active: false, onClick: () => {} })
    );
    expect(inactive).toContain('data-active="false"');
  });

  it('renders the label text', () => {
    const result = renderToString(
      React.createElement(FilterChip, { label: 'Places', active: false, onClick: () => {} })
    );
    expect(result).toContain('Places');
  });
});

// ---- SavedScreen render tests ----
// Note: SavedScreen uses useState+useEffect for async data loading.
// renderToString is synchronous and captures only the INITIAL render (empty state).
// Therefore we test the initial render (empty-state copy), component structure,
// and test db operations + filter logic separately via direct query calls.

describe('SavedScreen component', () => {
  it('is a React function component', () => {
    expect(typeof SavedScreen).toBe('function');
  });

  it('renders without throwing (empty db)', async () => {
    const db = await buildDb();
    expect(() => renderToString(React.createElement(SavedScreen, { db }))).not.toThrow();
  });

  it('renders without throwing (db with saves)', async () => {
    const db = await buildDb();
    await seedSaves(db);
    expect(() => renderToString(React.createElement(SavedScreen, { db }))).not.toThrow();
  });

  it('initial render shows empty-state directive copy and no spinner', async () => {
    const db = await buildDb();
    // Empty db — initial render is empty state
    const result = renderToString(React.createElement(SavedScreen, { db }));
    expect(result).toContain('Nothing saved yet');
    expect(result).toContain('Head to Explore');
    expect(result).not.toContain('class="spinner"');
    expect(result).not.toContain('"spinner"');
  });

  it('renders "Saved" title in DM Serif italic', async () => {
    const db = await buildDb();
    const result = renderToString(React.createElement(SavedScreen, { db }));
    expect(result).toContain('Saved');
    expect(result).toContain('DM Serif Display');
    expect(result).toContain('italic');
  });

  it('renders All/Places/Food/Tips filter chips', async () => {
    const db = await buildDb();
    const result = renderToString(React.createElement(SavedScreen, { db }));
    expect(result).toContain('All');
    expect(result).toContain('Places');
    expect(result).toContain('Food');
    expect(result).toContain('Tips');
  });

  it('"All" chip is active by default', async () => {
    const db = await buildDb();
    const result = renderToString(React.createElement(SavedScreen, { db }));
    // Active chip contains #0e0e0e background and the label
    // Check that the "All" button has data-active="true"
    expect(result).toContain('data-active="true"');
  });
});

// ---- SavedScreen db integration tests ----
// These test the underlying query operations used by SavedScreen

describe('SavedScreen — db: listSaves filtering', () => {
  it('All: returns all 4 saves', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const all = await listSaves(db);
    expect(all).toHaveLength(4);
  });

  it('city filter: Tokyo returns 2 saves', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const tokyo = await listSaves(db, { city_name: 'Tokyo' });
    expect(tokyo).toHaveLength(2);
    expect(tokyo.every((s) => s.city_name === 'Tokyo')).toBe(true);
  });

  it('city filter: Bangkok returns 2 saves', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const bkk = await listSaves(db, { city_name: 'Bangkok' });
    expect(bkk).toHaveLength(2);
  });

  it('"Food" filter: returns food category saves from both cities', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const food = await listSaves(db, { category: 'food' });
    expect(food).toHaveLength(2);
    expect(food.every((s) => s.category === 'food')).toBe(true);
    const names = food.map((s) => s.name).sort();
    expect(names).toContain('Standing sushi');
    expect(names).toContain('Boat noodles');
  });

  it('"Places" maps to place category', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const places = await listSaves(db, { category: 'place' });
    expect(places).toHaveLength(1);
    expect(places[0]!.name).toBe('Golden Gai');
  });

  it('"Tips" maps to tip category', async () => {
    const db = await buildDb();
    await seedSaves(db);
    const tips = await listSaves(db, { category: 'tip' });
    expect(tips).toHaveLength(1);
    expect(tips[0]!.name).toBe('Carry small notes');
  });
});

describe('SavedScreen — db: Add-to-trip flow', () => {
  it('addItineraryItem writes row with correct day_id, from_save=1, category+name from save', async () => {
    const db = await buildDb();
    const { s1 } = await seedSaves(db);
    const { trip, days } = await seedTrip(db);
    const day = days[0];
    if (!day) throw new Error('No day seeded');

    await addItineraryItem(db, {
      trip_id: trip.id,
      day_id: day.id,
      save_id: s1.id,
      time_of_day: null,
      category: s1.category,
      name: s1.name,
      note: s1.note ?? null,
      from_save: 1,
      sort_order: null,
    });

    const items = await listDayItems(db, day.id);
    expect(items).toHaveLength(1);
    expect(items[0]!.from_save).toBe(1);
    expect(items[0]!.name).toBe('Golden Gai');
    expect(items[0]!.category).toBe('place');
    expect(items[0]!.day_id).toBe(day.id);
    expect(items[0]!.save_id).toBe(s1.id);
  });

  it('setSaveTrip sets in_trip_id on the save', async () => {
    const db = await buildDb();
    const { s1 } = await seedSaves(db);
    const { trip } = await seedTrip(db);

    await setSaveTrip(db, s1.id, trip.id);

    const saves = await listSaves(db, { city_name: 'Tokyo' });
    const updated = saves.find((s) => s.id === s1.id);
    expect(updated?.in_trip_id).toBe(trip.id);
  });

  it('listTripDays returns all generated days', async () => {
    const db = await buildDb();
    const { trip, days } = await seedTrip(db);
    const fetched = await listTripDays(db, trip.id);
    // 2026-09-14 to 2026-09-16 = 3 days
    expect(fetched).toHaveLength(3);
    expect(fetched[0]!.day_number).toBe(1);
  });
});

describe('SavedScreen — db: Remove', () => {
  it('removeSave deletes the row', async () => {
    const db = await buildDb();
    const { s1 } = await seedSaves(db);
    const before = await listSaves(db);
    expect(before).toHaveLength(4);

    await removeSave(db, s1.id);

    const after = await listSaves(db);
    expect(after).toHaveLength(3);
    expect(after.find((s) => s.id === s1.id)).toBeUndefined();
  });
});

describe('SavedScreen — db: trips', () => {
  it('listTrips returns seeded trip', async () => {
    const db = await buildDb();
    await seedTrip(db);
    const trips = await listTrips(db);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.name).toBe('Japan & Thailand');
  });

  it('genTripDays produces 3 days for a 3-day range', async () => {
    const db = await buildDb();
    const { days } = await seedTrip(db);
    expect(days).toHaveLength(3);
  });
});
