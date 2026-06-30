import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, upsertCity } from '../db/queries.ts';
import { getOrGenerateGuide, expandDetail } from './guide.ts';
import { readCachedGuide } from './guide-cache.ts';

const MOCK_GUIDE = {
  tagline: 'Test city',
  vibe: 'urban',
  essentials: { currency: 'USD', best_rate: 'ATM', temp_range: '20-30', best_months: 'Jan', language: 'En', water: 'OK', power: 'A', tipping: 'Yes' },
  visa: { requirement: 'Visa-free', duration: '90', notes: 'Easy' },
  transport: [{ mode: 'Bus', desc: 'Good' }],
  safety: { overall: 'Safe', score: 4, tips: ['Be careful'] },
  hidden_gems: [{ name: 'Place', type: 'Neighbourhood', why: 'Nice' }],
  food: { must_try: [{ name: 'Food', note: 'Good' }], budget: '$10', note: 'Affordable' },
  local_tips: ['Tip 1', 'Tip 2'],
};

describe('getOrGenerateGuide', () => {
  it('returns cached guide without calling fetch', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await upsertCity(db, {
      id: 'city_test',
      name: 'TestCity',
      country: 'Testland',
      colour: '#abc',
      tagline: 'Test',
      guide_json: JSON.stringify(MOCK_GUIDE),
    });

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => { fetchCalled = true; return new Response('{}'); }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'TestCity', country: 'Testland', colour: '#abc' }, 'GB');
      expect(fetchCalled).toBe(false);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.guide.tagline).toBe('Test city');
        expect(result.city).toBeTruthy();
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('calls fetch when no cached guide and caches result', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(JSON.stringify({ guide: MOCK_GUIDE }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'NewCity', country: 'Land', colour: '#def' }, 'GB');
      expect(fetchCalled).toBe(true);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.guide.tagline).toBe('Test city');
        const cached = readCachedGuide(result.city.guide_json);
        expect(cached?.passportCode).toBe('GB');
        expect(cached?.guide.tagline).toBe('Test city');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { ok: false, reason: "offline" } when fetch rejects and no cache', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('Network error'); }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'OfflineCity', country: 'Nowhere', colour: '#000' }, 'GB');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('offline');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // ── Discriminated-result tests ───────────────────────────────────────────

  it('discriminated: fetch 200 with valid guide → { ok: true, city, guide }', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ guide: MOCK_GUIDE }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'DiscCity', country: 'Land', colour: '#111' }, 'GB');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.city).toBeTruthy();
        expect(result.guide.tagline).toBe('Test city');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('discriminated: fetch throws (network reject) → { ok: false, reason: "offline" }', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'NetErrCity', country: 'Land', colour: '#222' }, 'GB');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('offline');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('discriminated: fetch 502 → { ok: false, reason: "failed" }', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'malformed' }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'BadCity', country: 'Land', colour: '#333' }, 'GB');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('failed');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // ── Preferences-passing tests ────────────────────────────────────────────

  it('passes preferences in the fetch body when provided', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    let capturedBody: Record<string, unknown> | null = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, opts: RequestInit) => {
      capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
      return new Response(JSON.stringify({ guide: MOCK_GUIDE }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    try {
      await getOrGenerateGuide(db, { name: 'PrefCity', country: 'Land', colour: '#fff' }, 'GB', ['food', 'coffee']);
      expect(capturedBody).not.toBeNull();
      expect(capturedBody!['preferences']).toEqual(['food', 'coffee']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('does NOT include preferences key when none provided', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    let capturedBody: Record<string, unknown> | null = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, opts: RequestInit) => {
      capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
      return new Response(JSON.stringify({ guide: MOCK_GUIDE }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    try {
      await getOrGenerateGuide(db, { name: 'NoPrefsCity', country: 'Land', colour: '#eee' }, 'GB');
      expect(capturedBody).not.toBeNull();
      expect(capturedBody!['preferences']).toBeUndefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('uses cached guide and does NOT call fetch even when preferences differ', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await upsertCity(db, {
      id: 'city_cached',
      name: 'CachedCity',
      country: 'Cacheland',
      colour: '#aaa',
      tagline: 'Cached',
      guide_json: JSON.stringify(MOCK_GUIDE),
    });

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => { fetchCalled = true; return new Response('{}'); }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'CachedCity', country: 'Cacheland', colour: '#aaa' }, 'GB', ['art', 'music']);
      expect(fetchCalled).toBe(false);
      expect(result.ok).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('regenerates an unscoped cached guide when the passport differs from the seed context', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    await upsertCity(db, {
      id: 'city_cached',
      name: 'CachedCity',
      country: 'Cacheland',
      colour: '#aaa',
      tagline: 'Cached',
      guide_json: JSON.stringify(MOCK_GUIDE),
    });

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(JSON.stringify({ guide: MOCK_GUIDE }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    try {
      const result = await getOrGenerateGuide(db, { name: 'CachedCity', country: 'Cacheland', colour: '#aaa' }, 'IN');
      expect(fetchCalled).toBe(true);
      expect(result.ok).toBe(true);
      if (result.ok) {
        const cached = readCachedGuide(result.city.guide_json);
        expect(cached?.passportCode).toBe('IN');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

// ── expandDetail client function ─────────────────────────────────────────────

describe('expandDetail', () => {
  it('returns { ok: true, text } on a successful fetch', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ text: 'Two sentences of practical detail here.' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;
    try {
      const result = await expandDetail({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'Golden Gai', context: 'Tiny bars.' });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.text).toBe('Two sentences of practical detail here.');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { ok: false } when the fetch returns a 502', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'gateway error' }), { status: 502 })
    ) as unknown as typeof fetch;
    try {
      const result = await expandDetail({ city: 'Tokyo', country: 'Japan', kind: 'food', title: 'Tonkatsu', context: 'Queue.' });
      expect(result.ok).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { ok: false } when the fetch throws (network error)', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    try {
      const result = await expandDetail({ city: 'Tokyo', country: 'Japan', kind: 'tip', title: 'Carry cash', context: 'Tip.' });
      expect(result.ok).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { ok: false } when the response has no text field', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'something else' }), { status: 200, headers: { 'content-type': 'application/json' } })
    ) as unknown as typeof fetch;
    try {
      const result = await expandDetail({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'X', context: '' });
      expect(result.ok).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { ok: false } when the text is an empty string', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ text: '' }), { status: 200, headers: { 'content-type': 'application/json' } })
    ) as unknown as typeof fetch;
    try {
      const result = await expandDetail({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'X', context: '' });
      expect(result.ok).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('POSTs to /api/apps/wayfarer/expand with correct body shape', async () => {
    const origFetch = globalThis.fetch;
    let capturedUrl: string | undefined;
    let capturedBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (url: unknown, opts: RequestInit) => {
      capturedUrl = url as string;
      capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
      return new Response(JSON.stringify({ text: 'Details.' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    try {
      await expandDetail({ city: 'Bangkok', country: 'Thailand', kind: 'food', title: 'Boat noodles', context: 'Tiny bowls.' });
      expect(capturedUrl).toBe('/api/apps/wayfarer/expand');
      expect(capturedBody).not.toBeNull();
      expect(capturedBody!['city']).toBe('Bangkok');
      expect(capturedBody!['country']).toBe('Thailand');
      expect(capturedBody!['kind']).toBe('food');
      expect(capturedBody!['title']).toBe('Boat noodles');
      expect(capturedBody!['context']).toBe('Tiny bowls.');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
