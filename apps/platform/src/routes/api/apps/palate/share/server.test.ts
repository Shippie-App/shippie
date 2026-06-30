/**
 * Tests for POST /api/apps/palate/share and DELETE /api/apps/palate/share.
 *
 * Covers: valid recipe share → {ok,id}; re-POST same (anonKey,kind,clientId) →
 * updates same row (no dup); oversized payload (>16KB) → 400; bad kind → 400;
 * status/report_count/import_count preserved on re-share; DELETE author-only.
 */
import { describe, expect, test } from 'vitest';
import { DELETE, POST } from './+server';
import { fakePalateDb } from '$lib/server/palate/fake-d1';

const ANON = 'aaaabbbb-cccc-dddd-eeee-000000000001';
const ANON2 = 'aaaabbbb-cccc-dddd-eeee-000000000002';

function event(method: 'POST' | 'DELETE', body: unknown, db: ReturnType<typeof fakePalateDb>) {
  return {
    request: new Request('https://shippie.app/api/apps/palate/share', {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0] & Parameters<typeof DELETE>[0];
}

const VALID_RECIPE = {
  anonKey: ANON,
  kind: 'recipe',
  clientId: 'recipe-001',
  title: 'Miso Soup',
  handle: 'Cook',
  tags: ['japanese', 'soup'],
  servings: 4,
  payload: JSON.stringify({ steps: ['boil dashi', 'add miso'], ingredients: ['dashi', 'miso'] }),
};

describe('POST /api/apps/palate/share', () => {
  test('valid recipe share returns {ok, id} and creates a row', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', VALID_RECIPE, db));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);
    expect(typeof body.id).toBe('string');
    expect(body.id.length).toBeGreaterThan(0);
    expect(db.shares).toHaveLength(1);
    expect(db.shares[0].kind).toBe('recipe');
    expect(db.shares[0].status).toBe('visible');
    expect(db.shares[0].report_count).toBe(0);
    expect(db.shares[0].import_count).toBe(0);
    expect(db.shares[0].tags).toBe('japanese,soup');
    expect(db.shares[0].servings).toBe(4);
  });

  test('re-POST same (anonKey,kind,clientId) updates the row, no duplicate', async () => {
    const db = fakePalateDb();
    const res1 = await POST(event('POST', VALID_RECIPE, db));
    const id1 = ((await res1.json()) as { id: string }).id;
    expect(db.shares).toHaveLength(1);

    const updated = { ...VALID_RECIPE, title: 'Miso Soup — Spicy' };
    const res2 = await POST(event('POST', updated, db));
    const body2 = (await res2.json()) as { id: string };
    expect(body2.id).toBe(id1); // stable id
    expect(db.shares).toHaveLength(1); // no duplicate
    expect(db.shares[0].title).toBe('Miso Soup — Spicy');
  });

  test('re-POST does not reset status of a moderated row', async () => {
    const db = fakePalateDb();
    await POST(event('POST', VALID_RECIPE, db));
    db.shares[0].status = 'hidden';
    await POST(event('POST', VALID_RECIPE, db));
    expect(db.shares[0].status).toBe('hidden');
  });

  test('re-POST does not reset report_count or import_count', async () => {
    const db = fakePalateDb();
    await POST(event('POST', VALID_RECIPE, db));
    db.shares[0].report_count = 3;
    db.shares[0].import_count = 7;
    await POST(event('POST', VALID_RECIPE, db));
    expect(db.shares[0].report_count).toBe(3);
    expect(db.shares[0].import_count).toBe(7);
  });

  test('oversized payload (> 16KB) returns 400', async () => {
    const db = fakePalateDb();
    const big = { ...VALID_RECIPE, payload: 'x'.repeat(16385) };
    const res = await POST(event('POST', big, db));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('payload-too-large');
    expect(db.shares).toHaveLength(0);
  });

  test('payload at exactly 16KB is accepted', async () => {
    const db = fakePalateDb();
    const ok = { ...VALID_RECIPE, payload: 'x'.repeat(16 * 1024) };
    const res = await POST(event('POST', ok, db));
    expect(res.status).toBe(200);
  });

  test('bad kind returns 400', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', { ...VALID_RECIPE, kind: 'bag' }, db));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid-kind');
  });

  test('invalid anonKey returns 400', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', { ...VALID_RECIPE, anonKey: 'no' }, db));
    expect(res.status).toBe(400);
  });

  test('missing title returns 400', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', { ...VALID_RECIPE, title: '   ' }, db));
    expect(res.status).toBe(400);
  });

  test('invalid servings returns 400', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', { ...VALID_RECIPE, servings: -2 }, db));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid-servings');
  });

  test('tags accepted as a plain string', async () => {
    const db = fakePalateDb();
    const res = await POST(event('POST', { ...VALID_RECIPE, tags: 'vegan,quick' }, db));
    expect(res.status).toBe(200);
    expect(db.shares[0].tags).toBe('vegan,quick');
  });

  test('no DB returns 503', async () => {
    const res = await POST({
      request: new Request('https://shippie.app/api/apps/palate/share', {
        method: 'POST',
        body: JSON.stringify(VALID_RECIPE),
        headers: { 'content-type': 'application/json' },
      }),
      platform: { env: {} },
    } as never);
    expect(res.status).toBe(503);
  });
});

describe('DELETE /api/apps/palate/share', () => {
  test('deletes the author row', async () => {
    const db = fakePalateDb();
    await POST(event('POST', VALID_RECIPE, db));
    expect(db.shares).toHaveLength(1);

    const res = await DELETE(event('DELETE', { anonKey: ANON, kind: 'recipe', clientId: 'recipe-001' }, db));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    expect(db.shares).toHaveLength(0);
  });

  test("DELETE with wrong anonKey does not remove another author's row", async () => {
    const db = fakePalateDb();
    await POST(event('POST', VALID_RECIPE, db));
    await DELETE(event('DELETE', { anonKey: ANON2, kind: 'recipe', clientId: 'recipe-001' }, db));
    expect(db.shares).toHaveLength(1);
  });

  test('DELETE on non-existent row still returns ok (idempotent)', async () => {
    const db = fakePalateDb();
    const res = await DELETE(event('DELETE', { anonKey: ANON, kind: 'recipe', clientId: 'nope' }, db));
    expect(res.status).toBe(200);
  });

  test('invalid kind returns 400', async () => {
    const db = fakePalateDb();
    const res = await DELETE(event('DELETE', { anonKey: ANON, kind: 'bag', clientId: 'x' }, db));
    expect(res.status).toBe(400);
  });
});
