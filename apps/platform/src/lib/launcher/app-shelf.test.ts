import { describe, expect, it } from 'vitest';
import { buildAppShelf } from './app-shelf';
import type { AppEntry } from './app-entry';

function app(over: Partial<AppEntry>): AppEntry {
  return {
    slug: 'tap',
    name: 'Tap',
    shortName: 'Tap',
    description: 'tap things',
    themeColor: '#000',
    category: 'tools',
    kind: 'local',
    surface: 'featured',
    availability: 'live',
    intents: { provides: [], consumes: [] },
    firstPartySigned: true,
    ...over,
  };
}

const catalog: AppEntry[] = [
  app({ slug: 'cycle', name: 'Cycle', category: 'health-fitness' }),
  app({ slug: 'tab', name: 'Tab', category: 'social' }),
  app({ slug: 'ledger', name: 'Ledger', category: 'productivity' }),
  app({ slug: 'chiwit', name: 'Chiwit', category: 'health-fitness' }),
  app({ slug: 'palate', name: 'Palate', category: 'food-drink' }),
  // archived alias surfaces (legacy slugs that should NEVER display)
  app({ slug: 'recipe', availability: 'redirect', redirectTo: 'palate' }),
  app({ slug: 'cooking', availability: 'redirect', redirectTo: 'palate' }),
  // upcoming (golazo case): hidden by default, promoted in world-cup phase
  app({ slug: 'golazo', name: 'Golazo', category: 'games', availability: 'upcoming' }),
  // archived (no successor): hidden everywhere
  app({ slug: 'snap-and-forget', availability: 'archived' }),
];

describe('buildAppShelf', () => {
  it('hides archived, redirect, and upcoming entries from every section', () => {
    const shelf = buildAppShelf({ catalog });
    const shown = shelf.allLive.map((t) => t.slug);
    expect(shown).toContain('cycle');
    expect(shown).toContain('palate');
    expect(shown).not.toContain('recipe');
    expect(shown).not.toContain('cooking');
    expect(shown).not.toContain('golazo');
    expect(shown).not.toContain('snap-and-forget');
  });

  it('promotes upcoming slugs to live for the listed phase', () => {
    const shelf = buildAppShelf({
      catalog,
      phase: 'world-cup',
      promotions: { promote: ['golazo'] },
    });
    expect(shelf.allLive.map((t) => t.slug)).toContain('golazo');
  });

  it('places active + live + pinned + recent in Quick, in that priority', () => {
    const shelf = buildAppShelf({
      catalog,
      activeSlug: 'tab',
      liveSlugs: ['cycle'],
      pinnedSlugs: ['ledger'],
      recentSlugs: ['palate'],
    });
    const quick = shelf.sections.find((s) => s.id === 'quick');
    expect(quick).toBeDefined();
    expect(quick!.apps.map((t) => t.slug)).toEqual(['tab', 'cycle', 'ledger', 'palate']);
  });

  it('canonicalises pinned/recent slugs before lookup', () => {
    // User saved `recipe` before SLUG_ALIASES landed; it should
    // resolve to `palate` in Quick instead of being silently dropped.
    const shelf = buildAppShelf({
      catalog,
      pinnedSlugs: ['recipe'],
      recentSlugs: ['chiwit'],
    });
    const quick = shelf.sections.find((s) => s.id === 'quick');
    expect(quick).toBeDefined();
    expect(quick!.apps.map((t) => t.slug)).toEqual(['palate', 'chiwit']);
  });

  it('omits Quick when nothing is pinned, recent, active, or live', () => {
    const shelf = buildAppShelf({ catalog });
    expect(shelf.sections.find((s) => s.id === 'quick')).toBeUndefined();
  });

  it('All excludes anything already in Quick', () => {
    const shelf = buildAppShelf({ catalog, pinnedSlugs: ['cycle'] });
    const quick = shelf.sections.find((s) => s.id === 'quick');
    const all = shelf.sections.find((s) => s.id === 'all');
    expect(quick!.apps.map((t) => t.slug)).toEqual(['cycle']);
    expect(all!.apps.map((t) => t.slug)).not.toContain('cycle');
  });

  it('filters by query across both Quick and All', () => {
    const shelf = buildAppShelf({
      catalog,
      pinnedSlugs: ['cycle', 'palate'],
      query: 'palate',
    });
    const quick = shelf.sections.find((s) => s.id === 'quick');
    const all = shelf.sections.find((s) => s.id === 'all');
    expect(quick!.apps.map((t) => t.slug)).toEqual(['palate']);
    expect(all).toBeUndefined();
  });

  it('filters by category', () => {
    const shelf = buildAppShelf({ catalog, categoryFilter: 'food-drink' });
    expect(shelf.allLive.map((t) => t.slug)).toEqual(['palate']);
  });

  it('deduplicates aliased entries arriving from multiple sources', () => {
    // Suppose two upstream sources both surface "recipe" and "palate".
    // After canonicalisation only the live one survives, exactly once.
    const dupCatalog: AppEntry[] = [
      app({ slug: 'palate', name: 'Palate' }),
      app({ slug: 'recipe', availability: 'redirect', redirectTo: 'palate' }),
    ];
    const shelf = buildAppShelf({ catalog: dupCatalog });
    expect(shelf.allLive.map((t) => t.slug)).toEqual(['palate']);
  });

  it('respects quickCap', () => {
    const big = Array.from({ length: 20 }, (_, i) =>
      app({ slug: `t${i}`, name: `T${i}` }),
    );
    const shelf = buildAppShelf({
      catalog: big,
      pinnedSlugs: big.map((t) => t.slug),
      quickCap: 5,
    });
    expect(shelf.sections.find((s) => s.id === 'quick')!.apps.length).toBe(5);
  });

  it('exposes a sorted visibleSlugs convenience for regression testing', () => {
    const shelf = buildAppShelf({ catalog });
    expect(shelf.visibleSlugs).toEqual([...shelf.visibleSlugs].sort());
  });
});
