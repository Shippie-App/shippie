/**
 * Tests for POST /api/apps/palate/share/import.
 *
 * Covers: fresh import bumps import_count + dedup row; repeat import from same
 * key is idempotent (no double-count); distinct keys each count; 404 for
 * removed/unknown shares; bad inputs rejected.
 */
import { describe, expect, test } from 'vitest';
import { POST } from './+server';
import { fakePalateDb } from '$lib/server/palate/fake-d1';
import type { RecipeShareRec } from '$lib/server/palate/fake-d1';

const KEY = (n: number) => `aaaabbbb-cccc-dddd-eeee-${String(n).padStart(12, '0')}`;

function seedShare(db: ReturnType<typeof fakePalateDb>, status = 'visible'): RecipeShareRec {
  const share: RecipeShareRec = {
    id: 'share-001',
    anon_key: KEY(0),
    handle: 'Cook',
    kind: 'recipe',
    client_id: 'c-001',
    title: 'Miso Soup',
    payload: '{}',
    tags: 'soup',
    servings: 4,
    status,
    report_count: 0,
    import_count: 0,
    created_at: 1000,
    updated_at: 1000,
  };
  db.shares.push(share);
  return share;
}

function eventFor(body: unknown, db: ReturnType<typeof fakePalateDb>) {
  return {
    request: new Request('https://shippie.app/api/apps/palate/share/import', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/apps/palate/share/import', () => {
  test('a fresh import bumps import_count and records a dedup row', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1) }, db));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; imported: boolean; importCount: number };
    expect(body.ok).toBe(true);
    expect(body.imported).toBe(true);
    expect(body.importCount).toBe(1);
    expect(db.imports).toHaveLength(1);
    expect(db.shares[0].import_count).toBe(1);
  });

  test('repeat import from the same key is idempotent (no double-count)', async () => {
    const db = fakePalateDb();
    seedShare(db);
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1) }, db));
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1) }, db));
    const body = (await res.json()) as { imported: boolean; importCount: number };
    expect(body.imported).toBe(false);
    expect(body.importCount).toBe(1);
    expect(db.imports).toHaveLength(1);
    expect(db.shares[0].import_count).toBe(1);
  });

  test('distinct keys each increment the count', async () => {
    const db = fakePalateDb();
    seedShare(db);
    for (let i = 1; i <= 3; i++) {
      await POST(eventFor({ shareId: 'share-001', anonKey: KEY(i) }, db));
    }
    expect(db.shares[0].import_count).toBe(3);
    expect(db.imports).toHaveLength(3);
  });

  test('404 for removed share', async () => {
    const db = fakePalateDb();
    seedShare(db, 'removed');
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1) }, db));
    expect(res.status).toBe(404);
    expect(db.imports).toHaveLength(0);
  });

  test('404 for unknown share', async () => {
    const db = fakePalateDb();
    const res = await POST(eventFor({ shareId: 'ghost', anonKey: KEY(1) }, db));
    expect(res.status).toBe(404);
  });

  test('invalid anonKey returns 400', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: 'no' }, db));
    expect(res.status).toBe(400);
  });

  test('invalid shareId returns 400', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: '', anonKey: KEY(1) }, db));
    expect(res.status).toBe(400);
  });

  test('no DB returns 503', async () => {
    const res = await POST({
      request: new Request('https://shippie.app/api/apps/palate/share/import', {
        method: 'POST',
        body: JSON.stringify({ shareId: 'share-001', anonKey: KEY(1) }),
        headers: { 'content-type': 'application/json' },
      }),
      platform: { env: {} },
    } as never);
    expect(res.status).toBe(503);
  });
});
