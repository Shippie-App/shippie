// apps/platform/src/lib/drops/local-app-drops.test.ts
import { describe, it, expect } from 'vitest';
import {
  listLocalAppDrops, addLocalAppDrop, removeLocalAppDrop,
  isAppDropExpired, pruneExpiredAppDrops, APP_DROPS_KEY,
} from './local-app-drops';

function memStore(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null), key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, v),
  } as Storage;
}
const drop = (slug: string, createdAt: string, expiresAt = '2999-01-01'): any => ({
  slug, title: slug, liveUrl: `https://shippie.app/${slug}`, claimUrl: '/c',
  expiresAt, deployId: 'd', files: 1, totalBytes: 1, createdAt,
});

describe('local-app-drops', () => {
  it('returns [] when empty or malformed', () => {
    const s = memStore();
    expect(listLocalAppDrops(s)).toEqual([]);
    s.setItem(APP_DROPS_KEY, 'not json');
    expect(listLocalAppDrops(s)).toEqual([]);
  });

  it('adds newest-first and upserts by slug', () => {
    const s = memStore();
    addLocalAppDrop(drop('a', '2026-01-01'), s);
    addLocalAppDrop(drop('b', '2026-01-02'), s);
    addLocalAppDrop({ ...drop('a', '2026-01-03'), title: 'A2' }, s);
    const list = listLocalAppDrops(s);
    expect(list.map((d) => d.slug)).toEqual(['a', 'b']);
    expect(list[0].title).toBe('A2');
  });

  it('removes by slug', () => {
    const s = memStore();
    addLocalAppDrop(drop('a', '1'), s); addLocalAppDrop(drop('b', '2'), s);
    expect(removeLocalAppDrop('a', s).map((d) => d.slug)).toEqual(['b']);
  });

  it('detects and prunes expired drops', () => {
    const s = memStore();
    const now = Date.parse('2026-06-22T12:00:00Z');
    addLocalAppDrop(drop('live', '2026-06-22', '2026-06-23T00:00:00Z'), s);
    addLocalAppDrop(drop('dead', '2026-06-20', '2026-06-21T00:00:00Z'), s);
    expect(isAppDropExpired(drop('dead', 'x', '2026-06-21T00:00:00Z'), now)).toBe(true);
    expect(pruneExpiredAppDrops(s, now).map((d) => d.slug)).toEqual(['live']);
  });
});
