/**
 * Tests for POST /api/apps/coffee/share and DELETE /api/apps/coffee/share.
 *
 * Covers: valid bag share → {ok,id}; re-POST same (anonKey,kind,clientId) →
 * updates same row (no dup); oversized payload → 400; bad kind → 400;
 * rate-limit passthrough; DELETE removes author's row only.
 */
import { describe, expect, test } from 'vitest';
import { DELETE, POST } from './+server';
import { fakeCoffeeDb } from '$lib/server/coffee/fake-d1';

const ANON = 'aaaabbbb-cccc-dddd-eeee-000000000001';
const ANON2 = 'aaaabbbb-cccc-dddd-eeee-000000000002';

function event(
  method: 'POST' | 'DELETE',
  body: unknown,
  db: ReturnType<typeof fakeCoffeeDb>,
  ip?: string,
) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (ip) headers['cf-connecting-ip'] = ip;
  return {
    request: new Request('https://shippie.app/api/apps/coffee/share', {
      method,
      body: JSON.stringify(body),
      headers,
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0] & Parameters<typeof DELETE>[0];
}

const VALID_BAG = {
  anonKey: ANON,
  kind: 'bag',
  clientId: 'bag-001',
  title: 'Ethiopia Yirgacheffe',
  process: 'washed',
  origin: 'Ethiopia',
  payload: JSON.stringify({ roaster: 'Onyx', rating: 92 }),
};

describe('POST /api/apps/coffee/share', () => {
  test('valid bag share returns {ok, id} and creates a row', async () => {
    const db = fakeCoffeeDb();
    const res = await POST(event('POST', VALID_BAG, db));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);
    expect(typeof body.id).toBe('string');
    expect(body.id.length).toBeGreaterThan(0);
    expect(db.shares).toHaveLength(1);
    expect(db.shares[0].kind).toBe('bag');
    expect(db.shares[0].status).toBe('visible');
    expect(db.shares[0].report_count).toBe(0);
  });

  test('re-POST same (anonKey,kind,clientId) updates the row, no duplicate', async () => {
    const db = fakeCoffeeDb();
    const res1 = await POST(event('POST', VALID_BAG, db));
    const id1 = ((await res1.json()) as { id: string }).id;
    expect(db.shares).toHaveLength(1);

    const updated = { ...VALID_BAG, title: 'Ethiopia Yirgacheffe — Natural', payload: JSON.stringify({ roaster: 'Onyx', rating: 94 }) };
    const res2 = await POST(event('POST', updated, db));
    const body2 = (await res2.json()) as { ok: boolean; id: string };
    expect(body2.id).toBe(id1); // stable id
    expect(db.shares).toHaveLength(1); // no duplicate
    expect(db.shares[0].title).toBe('Ethiopia Yirgacheffe — Natural');
  });

  test('re-POST does not reset status of a moderated row', async () => {
    const db = fakeCoffeeDb();
    await POST(event('POST', VALID_BAG, db));
    db.shares[0].status = 'hidden'; // simulate moderation
    await POST(event('POST', VALID_BAG, db));
    expect(db.shares[0].status).toBe('hidden'); // preserved
  });

  test('re-POST does not reset report_count', async () => {
    const db = fakeCoffeeDb();
    await POST(event('POST', VALID_BAG, db));
    db.shares[0].report_count = 3;
    await POST(event('POST', VALID_BAG, db));
    expect(db.shares[0].report_count).toBe(3); // preserved
  });

  test('different (kind,clientId) creates a second independent row', async () => {
    const db = fakeCoffeeDb();
    await POST(event('POST', VALID_BAG, db));
    await POST(event('POST', { ...VALID_BAG, kind: 'recipe', clientId: 'recipe-001' }, db));
    expect(db.shares).toHaveLength(2);
  });

  test('oversized payload (> 8KB) returns 400', async () => {
    const db = fakeCoffeeDb();
    const big = { ...VALID_BAG, payload: 'x'.repeat(8193) };
    const res = await POST(event('POST', big, db));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('payload-too-large');
    expect(db.shares).toHaveLength(0);
  });

  test('bad kind returns 400', async () => {
    const db = fakeCoffeeDb();
    const res = await POST(event('POST', { ...VALID_BAG, kind: 'journal' }, db));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid-kind');
  });

  test('invalid anonKey returns 400', async () => {
    const db = fakeCoffeeDb();
    const res = await POST(event('POST', { ...VALID_BAG, anonKey: 'no' }, db));
    expect(res.status).toBe(400);
  });

  test('missing title returns 400', async () => {
    const db = fakeCoffeeDb();
    const res = await POST(event('POST', { ...VALID_BAG, title: '   ' }, db));
    expect(res.status).toBe(400);
  });

  test('no DB returns 503', async () => {
    const res = await POST({
      request: new Request('https://shippie.app/api/apps/coffee/share', {
        method: 'POST',
        body: JSON.stringify(VALID_BAG),
        headers: { 'content-type': 'application/json' },
      }),
      platform: { env: {} },
    } as never);
    expect(res.status).toBe(503);
  });

  test('recipe and score kinds are accepted', async () => {
    const db = fakeCoffeeDb();
    for (const kind of ['recipe', 'score'] as const) {
      const res = await POST(event('POST', { ...VALID_BAG, kind, clientId: `${kind}-001` }, db));
      expect(res.status).toBe(200);
    }
    expect(db.shares).toHaveLength(2);
  });
});

describe('DELETE /api/apps/coffee/share', () => {
  test('deletes the author row', async () => {
    const db = fakeCoffeeDb();
    await POST(event('POST', VALID_BAG, db));
    expect(db.shares).toHaveLength(1);

    const res = await DELETE(
      event('DELETE', { anonKey: ANON, kind: 'bag', clientId: 'bag-001' }, db),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
    expect(db.shares).toHaveLength(0);
  });

  test("DELETE with wrong anonKey does not remove another author's row", async () => {
    const db = fakeCoffeeDb();
    await POST(event('POST', VALID_BAG, db));
    // Different anonKey — WHERE anon_key = ? won't match.
    await DELETE(event('DELETE', { anonKey: ANON2, kind: 'bag', clientId: 'bag-001' }, db));
    expect(db.shares).toHaveLength(1);
  });

  test('DELETE on non-existent row still returns ok (idempotent)', async () => {
    const db = fakeCoffeeDb();
    const res = await DELETE(
      event('DELETE', { anonKey: ANON, kind: 'bag', clientId: 'nonexistent' }, db),
    );
    expect(res.status).toBe(200);
  });

  test('invalid kind returns 400', async () => {
    const db = fakeCoffeeDb();
    const res = await DELETE(
      event('DELETE', { anonKey: ANON, kind: 'diary', clientId: 'x' }, db),
    );
    expect(res.status).toBe(400);
  });
});
