import { describe, it, expect } from 'vitest';
import { recentSlice } from './recent-drops';

describe('recentSlice', () => {
  it('returns at most 2 live drops, newest first', () => {
    const drops = [
      { id: 'a', createdAt: '2026-06-18T10:00:00Z', state: 'live' },
      { id: 'b', createdAt: '2026-06-18T11:00:00Z', state: 'live' },
      { id: 'c', createdAt: '2026-06-18T12:00:00Z', state: 'live' },
    ] as any;
    const r = recentSlice(drops);
    expect(r.map((d) => d.id)).toEqual(['c', 'b']);
  });

  it('skips deleted/expired and returns [] when none', () => {
    expect(recentSlice([{ id: 'x', state: 'deleted' }] as any)).toEqual([]);
    expect(recentSlice([{ id: 'y', state: 'expired' }] as any)).toEqual([]);
  });

  it('keeps only live drops when mixed with non-live', () => {
    const drops = [
      { id: 'live1', createdAt: '2026-06-18T09:00:00Z', state: 'live' },
      { id: 'dead', createdAt: '2026-06-18T12:00:00Z', state: 'deleted' },
      { id: 'gone', createdAt: '2026-06-18T11:00:00Z', state: 'expired' },
    ] as any;
    expect(recentSlice(drops).map((d) => d.id)).toEqual(['live1']);
  });

  it('returns [] for an empty list', () => {
    expect(recentSlice([])).toEqual([]);
  });
});

describe('recent row Open link href', () => {
  // RecentDrops renders <a class="open" href={drop.url ?? '#'}> per row. There is
  // no component-render harness here (no testing-library/jsdom), so we pin the
  // href-derivation rule the template relies on: a live row carries its drop.url
  // (with the #key fragment) so Open launches the sealed viewer; a missing url
  // falls back to '#'.
  const openHref = (drop: { url?: string }) => drop.url ?? '#';

  it('uses the drop url (with #key) for each live recent row', () => {
    const drops = [
      { id: 'a', createdAt: '2026-06-18T10:00:00Z', state: 'live', url: 'https://drops.shippie.app/drp-a/#key=AAA' },
      { id: 'b', createdAt: '2026-06-18T11:00:00Z', state: 'live', url: 'https://drops.shippie.app/drp-b/#key=BBB' },
    ] as any;
    const hrefs = recentSlice(drops).map(openHref);
    // newest-first, each row points at its own sealed-viewer url
    expect(hrefs).toEqual([
      'https://drops.shippie.app/drp-b/#key=BBB',
      'https://drops.shippie.app/drp-a/#key=AAA',
    ]);
  });

  it("falls back to '#' when a row has no url", () => {
    expect(openHref({})).toBe('#');
  });
});
