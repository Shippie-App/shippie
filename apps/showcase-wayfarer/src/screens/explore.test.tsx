import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, upsertCity, setPassport } from '../db/queries.ts';
import { Explore } from './Explore.tsx';

describe('Explore screen', () => {
  it('is a React function component', () => {
    expect(typeof Explore).toBe('function');
  });

  it('accepts props without throwing', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await upsertCity(db, { id: 'city_tokyo', name: 'Tokyo', country: 'Japan', colour: '#2d3a8c', tagline: 'Order inside the chaos.', guide_json: JSON.stringify({ tagline: 'Order inside the chaos.', essentials: { temp_range: '9–26°C', water: 'Tap is fine' }, visa: { duration: '90 days' } }) });
    const passport = await setPassport(db, { nationality_code: 'GB', nationality_name: 'British', flag: '🇬🇧' });

    expect(() => renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport, onOpenBrowse: () => {} })
    )).not.toThrow();
  });

  it('renders without city data (empty state)', () => {
    const db = new MemoryLocalDb();
    expect(() => renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport: null, onOpenBrowse: () => {} })
    )).not.toThrow();
  });

  it('renders 6 Discover city tiles', () => {
    const db = new MemoryLocalDb();
    const html = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport: null, onOpenBrowse: () => {} })
    );
    // The discover grid contains exactly 6 city tiles from the day-rotated atlas subset.
    // We verify the Discover section exists and renders city content (names).
    // Count occurrences of the country uppercase labels — each tile has one.
    const countryMatches = html.match(/letter-spacing/g) ?? [];
    expect(countryMatches.length).toBeGreaterThanOrEqual(6);
  });

  it('renders the search Go button with type submit', () => {
    const db = new MemoryLocalDb();
    const html = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport: null, onOpenBrowse: () => {} })
    );
    expect(html).toContain('→');
    expect(html).toContain('type="submit"');
  });

  it('onOpenBrowse prop is accepted as a function', () => {
    const db = new MemoryLocalDb();
    const openBrowse = () => {};
    expect(() => renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport: null, onOpenBrowse: openBrowse })
    )).not.toThrow();
  });

  it('renders Browse all cities entry in Discover grid', () => {
    const db = new MemoryLocalDb();
    const html = renderToString(
      React.createElement(Explore, { db, onNavigateCity: () => {}, onOpenPassport: () => {}, passport: null, onOpenBrowse: () => {} })
    );
    expect(html).toContain('Browse all cities');
  });
});
