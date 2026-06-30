// Tests for the client share layer: anonKey, payload builder, URL builder,
// and all three network functions (shareItem / unshareItem / fetchExplore).
// Every network call must return a calm no-op result on failure — never throws.

import { describe, test, expect, beforeEach } from 'bun:test';
import {
  getAnonKey,
  getHandle,
  setHandle,
  buildSharePayload,
  exploreUrl,
  shareItem,
  unshareItem,
  fetchExplore,
  reportShare,
} from './share.ts';
import type { Bag, CupScore, Recipe } from '../types.ts';

// ─── localStorage shim (same MemStorage pattern as db.test.ts) ─
class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();

// ─── Fixture helpers ────────────────────────────────────────────
const mockBag = (): Bag => ({
  id: 'bag-1',
  name: 'Kochere Natural',
  roasterName: 'Square Mile',
  process: 'Natural',
  originCountry: 'Ethiopia',
  originRegion: 'Yirgacheffe',
  variety: 'Heirloom',
  roastLevel: 'medium',
  gramsRemaining: 200,
  gramsOriginal: 250,
  status: 'active',
  notes: 'My secret personal notes should never leave the device',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const mockRecipe = (): Recipe => ({
  id: 'recipe-1',
  bagId: 'bag-1',
  method: 'v60',
  dose: 15,
  yield: 240,
  ratio: '1:16',
  grindSetting: 'medium',
  waterTemp: 94,
  totalTime: 180,
  steps: [{ label: 'Bloom', targetTime: 30, targetVolume: 45 }],
  isActive: true,
  isDialled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const mockScore = (): CupScore => ({
  id: 'score-1',
  bagId: 'bag-1',
  brightness: 8,
  body: 6,
  sweetness: 7,
  complexity: 7,
  clean: 8,
  tasteNotes: ['floral', 'citric'],
  published: false,
  createdAt: '2026-01-01T00:00:00.000Z',
});

// Helper: install a mock fetch
function mockFetch(impl: () => Promise<unknown>) {
  (globalThis as unknown as { fetch: unknown }).fetch = impl;
}

// ─── Tests ──────────────────────────────────────────────────────
describe('getAnonKey', () => {
  beforeEach(() => { localStorage.clear(); });

  test('generates a non-empty key on first call', () => {
    const key = getAnonKey();
    expect(key).toBeTruthy();
    expect(key.length).toBeGreaterThan(8);
  });

  test('returns the same key on repeated calls (persisted)', () => {
    const k1 = getAnonKey();
    const k2 = getAnonKey();
    expect(k1).toBe(k2);
  });
});

describe('getHandle / setHandle', () => {
  beforeEach(() => { localStorage.clear(); });

  test('returns undefined when not set', () => {
    expect(getHandle()).toBeUndefined();
  });

  test('round-trips a handle', () => {
    setHandle('lot_enthusiast');
    expect(getHandle()).toBe('lot_enthusiast');
  });

  test('trims whitespace from handles', () => {
    setHandle('  brewer  ');
    expect(getHandle()).toBe('brewer');
  });
});

describe('buildSharePayload — bag', () => {
  test('includes title, process, origin, clientId, kind', () => {
    const p = buildSharePayload('bag', mockBag());
    expect(p.kind).toBe('bag');
    expect(p.clientId).toBe('bag-1');
    expect(p.title).toBe('Kochere Natural');
    expect(p.process).toBe('Natural');
    expect(p.origin).toBe('Ethiopia');
  });

  test('excludes personal notes from the payload', () => {
    const p = buildSharePayload('bag', mockBag());
    expect(JSON.stringify(p)).not.toContain('secret');
    expect(JSON.stringify(p)).not.toContain('personal');
  });

  test('payload is within 8KB', () => {
    const p = buildSharePayload('bag', mockBag());
    expect(JSON.stringify(p).length).toBeLessThan(8192);
  });

  test('includes public bag fields in nested payload', () => {
    const p = buildSharePayload('bag', mockBag());
    const pl = p.payload as Record<string, unknown>;
    expect(pl.roaster).toBe('Square Mile');
    expect(pl.variety).toBe('Heirloom');
    expect(pl.roastLevel).toBe('medium');
  });
});

describe('buildSharePayload — recipe', () => {
  test('includes method, dose, ratio, grindSetting', () => {
    const p = buildSharePayload('recipe', mockRecipe());
    expect(p.kind).toBe('recipe');
    expect(p.clientId).toBe('recipe-1');
    const pl = p.payload as Record<string, unknown>;
    expect(pl.method).toBe('v60');
    expect(pl.dose).toBe(15);
    expect(pl.ratio).toBe('1:16');
  });

  test('caps steps at 10', () => {
    const r = { ...mockRecipe(), steps: Array(20).fill({ label: 'Step', targetTime: 30, targetVolume: 50 }) };
    const p = buildSharePayload('recipe', r);
    expect(((p.payload as Record<string, unknown>).steps as unknown[]).length).toBeLessThanOrEqual(10);
  });
});

describe('buildSharePayload — score', () => {
  test('includes all five axes and tasteNotes', () => {
    const p = buildSharePayload('score', mockScore());
    expect(p.kind).toBe('score');
    expect(p.clientId).toBe('score-1');
    const pl = p.payload as Record<string, unknown>;
    expect(pl.brightness).toBe(8);
    expect(pl.body).toBe(6);
    expect(pl.sweetness).toBe(7);
    expect(pl.complexity).toBe(7);
    expect(pl.clean).toBe(8);
    expect(pl.tasteNotes).toEqual(['floral', 'citric']);
  });

  test('caps tasteNotes at 20', () => {
    const s = { ...mockScore(), tasteNotes: Array(30).fill('note') };
    const p = buildSharePayload('score', s);
    expect(((p.payload as Record<string, unknown>).tasteNotes as string[]).length).toBeLessThanOrEqual(20);
  });
});

describe('exploreUrl', () => {
  test('includes active filters in query string', () => {
    const url = exploreUrl({ process: 'washed', origin: 'Ethiopia' });
    expect(url).toContain('process=washed');
    expect(url).toContain('origin=Ethiopia');
    expect(url).toContain('/api/apps/coffee/explore');
  });

  test('drops undefined filters — no stray "undefined" in URL', () => {
    const url = exploreUrl({ process: 'natural' });
    expect(url).not.toContain('undefined');
    expect(url).not.toContain('origin=');
  });

  test('returns URL with no query string when no filters provided', () => {
    const url = exploreUrl({});
    expect(url).not.toContain('?');
    expect(url).toContain('/api/apps/coffee/explore');
  });

  test('includes kind and cursor when provided', () => {
    const url = exploreUrl({ kind: 'bag', cursor: 'tok_abc' });
    expect(url).toContain('kind=bag');
    expect(url).toContain('cursor=tok_abc');
  });

  test('includes full-text search query', () => {
    const url = exploreUrl({ q: 'natural Ethiopia' });
    expect(url).toContain('q=');
    expect(url).toContain('Ethiopia');
  });
});

describe('shareItem — offline fallback', () => {
  beforeEach(() => { localStorage.clear(); });

  test('returns {ok:false, offline:true} when fetch throws', async () => {
    mockFetch(() => Promise.reject(new Error('offline')));
    const result = await shareItem('bag', mockBag());
    expect(result.ok).toBe(false);
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns {ok:false, offline:true} when server returns non-ok', async () => {
    mockFetch(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) }));
    const result = await shareItem('bag', mockBag());
    expect(result.ok).toBe(false);
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns {ok:true, id} on success', async () => {
    mockFetch(() =>
      Promise.resolve({ ok: true, json: async () => ({ ok: true, id: 'share-123' }) }),
    );
    const result = await shareItem('bag', mockBag());
    expect(result.ok).toBe(true);
    expect((result as { ok: true; id: string }).id).toBe('share-123');
  });

  test('never throws — always returns a result object', async () => {
    mockFetch(() => Promise.reject(new TypeError('fetch is not a function')));
    expect(async () => shareItem('recipe', mockRecipe())).not.toThrow();
  });
});

describe('unshareItem — offline fallback', () => {
  beforeEach(() => { localStorage.clear(); });

  test('returns {ok:false, offline:true} when fetch throws', async () => {
    mockFetch(() => Promise.reject(new Error('offline')));
    const result = await unshareItem('bag', 'bag-1');
    expect(result.ok).toBe(false);
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns {ok:true} on success', async () => {
    mockFetch(() =>
      Promise.resolve({ ok: true, json: async () => ({ ok: true }) }),
    );
    const result = await unshareItem('bag', 'bag-1');
    expect(result.ok).toBe(true);
  });
});

describe('fetchExplore — offline fallback', () => {
  test('returns {ok:false, offline:true} when fetch throws', async () => {
    mockFetch(() => Promise.reject(new Error('offline')));
    const result = await fetchExplore({});
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns {ok:false, offline:true} when server returns non-ok', async () => {
    mockFetch(() => Promise.resolve({ ok: false, status: 500, json: async () => ({}) }));
    const result = await fetchExplore({ process: 'washed' });
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns items array on success', async () => {
    const items = [{ id: 's1', kind: 'bag', title: 'Test Bag', payload: {}, createdAt: '2026-01-01' }];
    mockFetch(() =>
      Promise.resolve({ ok: true, json: async () => ({ items }) }),
    );
    const result = await fetchExplore({ process: 'washed' });
    expect(Array.isArray((result as { items: unknown[] }).items)).toBe(true);
    expect((result as { items: unknown[] }).items).toHaveLength(1);
  });

  test('passes filters through to the URL', async () => {
    let calledUrl = '';
    (globalThis as unknown as { fetch: (url: string) => Promise<unknown> }).fetch = (url: string) => {
      calledUrl = url;
      return Promise.reject(new Error('ok we captured it'));
    };
    await fetchExplore({ process: 'natural', kind: 'recipe' });
    expect(calledUrl).toContain('process=natural');
    expect(calledUrl).toContain('kind=recipe');
  });
});

describe('reportShare — offline fallback', () => {
  beforeEach(() => { localStorage.clear(); });

  test('returns {ok:false, offline:true} when fetch throws', async () => {
    mockFetch(() => Promise.reject(new Error('offline')));
    const result = await reportShare('share-1', 'spam');
    expect(result.ok).toBe(false);
    expect((result as { offline?: boolean }).offline).toBe(true);
  });

  test('returns {ok:true} on success', async () => {
    mockFetch(() =>
      Promise.resolve({ ok: true, json: async () => ({ ok: true }) }),
    );
    const result = await reportShare('share-1', 'inappropriate');
    expect(result.ok).toBe(true);
  });
});
