import { describe, expect, it, test } from 'vitest';
import {
  checkDeviceCodeRateLimit,
  checkMagicLinkRateLimit,
  rateLimitedResponse,
} from './rate-limit';

function makeMagicLinkDb(keys: string[] = []) {
  return {
    prepare() {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              keys.push(String(args[0]));
              return { count: 1, reset_at: new Date(Date.now() + 60_000).toISOString() };
            },
          };
        },
      };
    },
  } as unknown as import('@cloudflare/workers-types').D1Database;
}

function makeDurableLimitDb() {
  const rows = new Map<string, { count: number; reset_at: string }>();
  return {
    prepare() {
      const stmt = {
        _binds: [] as unknown[],
        bind(...args: unknown[]) {
          const next = Object.create(stmt) as typeof stmt;
          next._binds = args;
          return next;
        },
        async first<T = unknown>(): Promise<T | null> {
          const [key, newResetIso, nowIso] = this._binds as string[];
          const existing = rows.get(key);
          const next =
            !existing || existing.reset_at <= nowIso
              ? { count: 1, reset_at: newResetIso }
              : { count: existing.count + 1, reset_at: existing.reset_at };
          rows.set(key, next);
          return next as unknown as T;
        },
      };
      return stmt;
    },
  } as never;
}

function makeRequest(
  headers: Record<string, string> = {},
  cf?: { connectingIP?: string },
): Request {
  const req = new Request('https://shippie.app/auth/login', {
    method: 'POST',
    headers,
  });
  if (cf !== undefined) {
    (req as Request & { cf?: unknown }).cf = cf;
  }
  return req;
}

function reqFromIp(ip: string): Request {
  return new Request('https://shippie.app/api/auth/cli/approve', {
    headers: { 'cf-connecting-ip': ip },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('checkMagicLinkRateLimit IP source priority', () => {
  test('uses cf-connecting-ip when present', async () => {
    const keys: string[] = [];
    const db = makeMagicLinkDb(keys);
    const request = makeRequest({ 'cf-connecting-ip': '1.2.3.4' });

    await checkMagicLinkRateLimit({ db, request, email: 'a@b.com' });

    const ipKeys = keys.filter((k) => k.startsWith('auth:magic:ip:'));
    expect(ipKeys).toHaveLength(1);
    expect(ipKeys[0].slice('auth:magic:ip:'.length)).toHaveLength(64);
  });

  test('falls back to cf.connectingIP when cf-connecting-ip header is absent', async () => {
    const keys: string[] = [];
    const db = makeMagicLinkDb(keys);
    const request = makeRequest({}, { connectingIP: '5.6.7.8' });

    await checkMagicLinkRateLimit({ db, request, email: 'a@b.com' });

    const ipKeys = keys.filter((k) => k.startsWith('auth:magic:ip:'));
    expect(ipKeys).toHaveLength(1);
    expect(ipKeys[0].slice('auth:magic:ip:'.length)).toHaveLength(64);
  });

  test('ignores x-forwarded-for and falls through to local', async () => {
    const keys: string[] = [];
    const db = makeMagicLinkDb(keys);
    const request = makeRequest({ 'x-forwarded-for': '9.9.9.9' });

    await checkMagicLinkRateLimit({ db, request, email: 'a@b.com' });

    const ipKeys = keys.filter((k) => k.startsWith('auth:magic:ip:'));
    expect(ipKeys).toHaveLength(1);

    const actualDigest = ipKeys[0].slice('auth:magic:ip:'.length);
    expect(actualDigest).toBe(await sha256Hex('local'));
    expect(actualDigest).not.toBe(await sha256Hex('9.9.9.9'));
  });

  test('uses local sentinel when no IP source is available', async () => {
    const keys: string[] = [];
    const db = makeMagicLinkDb(keys);
    const request = makeRequest({});

    await checkMagicLinkRateLimit({ db, request, email: 'a@b.com' });

    const ipKeys = keys.filter((k) => k.startsWith('auth:magic:ip:'));
    expect(ipKeys).toHaveLength(1);
    expect(ipKeys[0]).toBe(`auth:magic:ip:${await sha256Hex('local')}`);
  });
});

describe('checkDeviceCodeRateLimit', () => {
  it('blocks after the per-IP approve ceiling within the window', async () => {
    const db = makeDurableLimitDb();
    const now = new Date('2026-06-21T12:00:00.000Z');
    const req = reqFromIp('203.0.113.7');

    for (let i = 0; i < 20; i += 1) {
      const result = await checkDeviceCodeRateLimit({ db, request: req, action: 'approve', now });
      expect(result.ok).toBe(true);
    }
    const blocked = await checkDeviceCodeRateLimit({ db, request: req, action: 'approve', now });
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it('scopes the limit per IP', async () => {
    const db = makeDurableLimitDb();
    const now = new Date('2026-06-21T12:00:00.000Z');
    for (let i = 0; i < 21; i += 1) {
      await checkDeviceCodeRateLimit({
        db,
        request: reqFromIp('203.0.113.7'),
        action: 'approve',
        now,
      });
    }

    const other = await checkDeviceCodeRateLimit({
      db,
      request: reqFromIp('198.51.100.2'),
      action: 'approve',
      now,
    });
    expect(other.ok).toBe(true);
  });

  it('separates ceilings per action', async () => {
    const db = makeDurableLimitDb();
    const now = new Date('2026-06-21T12:00:00.000Z');
    const req = reqFromIp('203.0.113.7');
    for (let i = 0; i < 21; i += 1) {
      await checkDeviceCodeRateLimit({ db, request: req, action: 'approve', now });
    }

    const poll = await checkDeviceCodeRateLimit({ db, request: req, action: 'poll', now });
    expect(poll.ok).toBe(true);
  });

  it('rateLimitedResponse emits 429 with a retry-after header', () => {
    const res = rateLimitedResponse({ retryAfterMs: 5000 });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('5');
  });
});
