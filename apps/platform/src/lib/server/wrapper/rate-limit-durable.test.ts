/**
 * Tests for checkRateLimitDurable — KV-backed windowed counter.
 *
 * Uses a Map-backed KVNamespace stub that honours get/put with expirationTtl.
 */
import { describe, expect, test, vi } from 'vitest';
import type { KVNamespace } from '@cloudflare/workers-types';
import { checkRateLimitDurable } from './rate-limit';

/** Minimal KVNamespace stub backed by a Map. Supports get/put with expirationTtl. */
function fakeKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string, _opts?: unknown) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
    list: vi.fn(async () => ({ keys: [], list_complete: true, cursor: '' })),
    getWithMetadata: vi.fn(async () => ({ value: null, metadata: null })),
  } as unknown as KVNamespace;
}

describe('checkRateLimitDurable', () => {
  test('allows requests up to the limit', async () => {
    const kv = fakeKv();
    const input = { kv, key: 'test:ip', limit: 3, windowMs: 60_000 };

    const r1 = await checkRateLimitDurable(input);
    expect(r1.ok).toBe(true);
    expect(r1.remaining).toBe(2);

    const r2 = await checkRateLimitDurable(input);
    expect(r2.ok).toBe(true);
    expect(r2.remaining).toBe(1);

    const r3 = await checkRateLimitDurable(input);
    expect(r3.ok).toBe(true);
    expect(r3.remaining).toBe(0);
  });

  test('blocks the (limit + 1)th request with a sensible retryAfterMs', async () => {
    const kv = fakeKv();
    const input = { kv, key: 'test:exceed', limit: 2, windowMs: 60_000 };

    await checkRateLimitDurable(input); // 1
    await checkRateLimitDurable(input); // 2

    const blocked = await checkRateLimitDurable(input); // 3 — should be blocked
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    // retryAfterMs should be at most the window length (60s) and at least 1s.
    expect(blocked.retryAfterMs).toBeGreaterThanOrEqual(1000);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  test('a new window (different bucket) resets the counter', async () => {
    const kv = fakeKv();
    const windowMs = 60_000;
    const limit = 2;

    // Exhaust the current window bucket.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await checkRateLimitDurable({ kv, key: 'test:window', limit, windowMs });
    await checkRateLimitDurable({ kv, key: 'test:window', limit, windowMs });

    const blocked = await checkRateLimitDurable({ kv, key: 'test:window', limit, windowMs });
    expect(blocked.ok).toBe(false);

    // Advance time to the next window bucket.
    nowSpy.mockReturnValue(1_000_000 + windowMs);
    const fresh = await checkRateLimitDurable({ kv, key: 'test:window', limit, windowMs });
    expect(fresh.ok).toBe(true);
    expect(fresh.remaining).toBe(limit - 1);

    nowSpy.mockRestore();
  });

  test('uses key scheme rl:<key>:<windowBucket>', async () => {
    const kv = fakeKv();
    const windowMs = 60_000;
    const nowMs = 1_750_000_000_000; // arbitrary fixed time
    vi.spyOn(Date, 'now').mockReturnValue(nowMs);

    await checkRateLimitDurable({ kv, key: 'cannon:take:1.2.3.4', limit: 8, windowMs });

    const expectedBucket = Math.floor(nowMs / windowMs);
    expect(kv.get).toHaveBeenCalledWith(`rl:cannon:take:1.2.3.4:${expectedBucket}`);
    expect(kv.put).toHaveBeenCalledWith(
      `rl:cannon:take:1.2.3.4:${expectedBucket}`,
      '1',
      expect.objectContaining({ expirationTtl: Math.ceil(windowMs / 1000) }),
    );

    vi.restoreAllMocks();
  });

  test('returns ok:true with remaining 0 on the last allowed request', async () => {
    const kv = fakeKv();
    const result = await checkRateLimitDurable({ kv, key: 'test:last', limit: 1, windowMs: 60_000 });
    expect(result.ok).toBe(true);
    expect(result.remaining).toBe(0);
    expect(result.retryAfterMs).toBe(0);
  });
});
