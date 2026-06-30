import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, putRate } from '../db/queries.ts';
import { getRateCached, convert, inverse, cityCurrencyCode, splitBalance } from './rates.ts';

const FROM = 'JPY';
const TO = 'GBP';
const MOCK_RATE = 0.0054;

describe('getRateCached', () => {
  it('returns cached rate (stale:false) without calling fetch when cache is fresh', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    // Insert a fresh rate (just now)
    await putRate(db, FROM, TO, MOCK_RATE);

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response('{}');
    }) as unknown as typeof fetch;

    try {
      const result = await getRateCached(db, FROM, TO);
      expect(fetchCalled).toBe(false);
      expect(result.stale).toBe(false);
      if (!result.stale) {
        expect(result.rate).toBe(MOCK_RATE);
        expect(typeof result.fetched_at).toBe('string');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('calls fetch and updates cache when cached rate is stale (> 4h old)', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    // Insert a stale rate manually (5 hours ago)
    const staleTime = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
    // We need to insert directly through putRate and then back-date it.
    // putRate sets fetched_at = now, so we manipulate the db directly by
    // calling putRate then updating fetched_at via another putRate with a trick.
    // Instead, use the db insert path by importing EXCHANGE_RATES_TABLE.
    // Simpler: just call getRate after putRate and note it won't be stale yet,
    // so we back-date by re-inserting with a known old time via the db directly.
    // We'll do this by having the MemoryLocalDb's update method.
    // Actually: putRate always sets fetched_at=now. To simulate stale, we insert
    // via db.insert after create, bypassing putRate's timestamp.
    const { EXCHANGE_RATES_TABLE } = await import('../db/schema.ts');
    await db.insert(EXCHANGE_RATES_TABLE, {
      id: `${FROM}:${TO}`,
      from_currency: FROM,
      to_currency: TO,
      rate: MOCK_RATE,
      fetched_at: staleTime,
    });

    const FRESH_RATE = 0.0051;
    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(
        JSON.stringify({ base: FROM, date: '2026-06-23', rates: { [TO]: FRESH_RATE } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    try {
      const result = await getRateCached(db, FROM, TO);
      expect(fetchCalled).toBe(true);
      expect(result.stale).toBe(false);
      if (!result.stale) {
        expect(result.rate).toBe(FRESH_RATE);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('calls fetch, caches result and returns rate when no cache exists', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const FRESH_RATE = 0.0053;
    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(
        JSON.stringify({ base: FROM, date: '2026-06-23', rates: { [TO]: FRESH_RATE } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    try {
      const result = await getRateCached(db, FROM, TO);
      expect(fetchCalled).toBe(true);
      expect(result.stale).toBe(false);
      if (!result.stale) {
        expect(result.rate).toBe(FRESH_RATE);
        expect(typeof result.fetched_at).toBe('string');
      }
      // Verify it's now cached — second call must not fetch
      fetchCalled = false;
      const result2 = await getRateCached(db, FROM, TO);
      expect(fetchCalled).toBe(false);
      expect(result2.stale).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns { rate: null, stale: true, message } when offline and no cache', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('Network error');
    }) as unknown as typeof fetch;

    try {
      const result = await getRateCached(db, FROM, TO);
      expect(result.stale).toBe(true);
      if (result.stale) {
        expect(result.rate).toBeNull();
        expect(result.message).toBe('Rate unavailable offline');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('convert', () => {
  it('convert(1000, 0.0054) ≈ 5.4 — 1000 JPY → £5.40', () => {
    expect(convert(1000, MOCK_RATE)).toBeCloseTo(5.4, 4);
  });

  it('convert(0, 0.0054) = 0', () => {
    expect(convert(0, MOCK_RATE)).toBe(0);
  });
});

describe('inverse', () => {
  it('inverse(5.4, 0.0054) ≈ 1000 — £5.40 → 1000 JPY', () => {
    expect(inverse(5.4, MOCK_RATE)).toBeCloseTo(1000, 0);
  });

  it('inverse(0, 0.0054) = 0', () => {
    expect(inverse(0, MOCK_RATE)).toBe(0);
  });

  it('inverse(amount, 0) = 0 (guard against division by zero)', () => {
    expect(inverse(100, 0)).toBe(0);
  });
});

// ─── cityCurrencyCode ─────────────────────────────────────────────────────────

describe('cityCurrencyCode — guide essentials string parsing', () => {
  it('"Thai Baht (฿)" → THB', () => {
    expect(cityCurrencyCode('bangkok', 'Thai Baht (฿)')).toBe('THB');
  });

  it('"Japanese Yen (¥)" → JPY', () => {
    expect(cityCurrencyCode('tokyo', 'Japanese Yen (¥)')).toBe('JPY');
  });

  it('"Euro (€)" → EUR', () => {
    expect(cityCurrencyCode('lisbon', 'Euro (€)')).toBe('EUR');
  });

  it('"Vietnamese Dong (₫)" → VND', () => {
    expect(cityCurrencyCode('hanoi', 'Vietnamese Dong (₫)')).toBe('VND');
  });

  it('"Icelandic Króna (kr)" → ISK (full name match)', () => {
    expect(cityCurrencyCode('reykjavik', 'Icelandic Króna (kr)')).toBe('ISK');
  });

  it('"Mexican Peso (MXN / $)" → MXN (multi-word name)', () => {
    expect(cityCurrencyCode('mexico city', 'Mexican Peso (MXN / $)')).toBe('MXN');
  });

  it('"US Dollar ($)" → USD', () => {
    expect(cityCurrencyCode('new york', 'US Dollar ($)')).toBe('USD');
  });

  it('"South Korean Won (₩)" → KRW (symbol fallback)', () => {
    // "south korean won" is in CURRENCY_NAME_MAP
    expect(cityCurrencyCode('seoul', 'South Korean Won (₩)')).toBe('KRW');
  });

  it('"Indian Rupee (₹)" → INR', () => {
    expect(cityCurrencyCode('delhi', 'Indian Rupee (₹)')).toBe('INR');
  });

  it('"Turkish Lira (₺)" → TRY', () => {
    expect(cityCurrencyCode('istanbul', 'Turkish Lira (₺)')).toBe('TRY');
  });

  it('"Swiss Franc (CHF)" → CHF (ISO in parens fallback)', () => {
    expect(cityCurrencyCode('zurich', 'Swiss Franc (CHF)')).toBe('CHF');
  });

  it('unknown city + no guide string → USD', () => {
    expect(cityCurrencyCode('atlantis')).toBe('USD');
  });

  it('unknown string → USD', () => {
    expect(cityCurrencyCode('mystery', 'Unknown Frog Currency')).toBe('USD');
  });

  it('known city name used as last resort when guide string misses', () => {
    // bangkok in seed map → THB (no guide string)
    expect(cityCurrencyCode('bangkok')).toBe('THB');
  });
});

// ─── splitBalance ─────────────────────────────────────────────────────────────

describe('splitBalance', () => {
  it('Me paid £10 split=1 → +5 (they owe half)', () => {
    expect(splitBalance([{ amount_home: 10, paid_by: 'Me', split: 1 }])).toBe(5);
  });

  it('Them paid £20 split=1 → -10 (I owe half)', () => {
    expect(splitBalance([{ amount_home: 20, paid_by: 'Them', split: 1 }])).toBe(-10);
  });

  it('Me paid £30 split=0 (not split) → +30 (they owe full)', () => {
    expect(splitBalance([{ amount_home: 30, paid_by: 'Me', split: 0 }])).toBe(30);
  });

  it('balanced: Me paid £10 split=1 + Them paid £10 split=1 → 0', () => {
    expect(
      splitBalance([
        { amount_home: 10, paid_by: 'Me', split: 1 },
        { amount_home: 10, paid_by: 'Them', split: 1 },
      ]),
    ).toBe(0);
  });

  it('empty expenses → 0', () => {
    expect(splitBalance([])).toBe(0);
  });

  it('paid_by null expenses contribute 0', () => {
    expect(splitBalance([{ amount_home: 50, paid_by: null, split: 1 }])).toBe(0);
  });
});
