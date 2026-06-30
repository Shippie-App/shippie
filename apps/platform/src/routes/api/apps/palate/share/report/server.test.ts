/**
 * Tests for POST /api/apps/palate/share/report.
 *
 * Mirrors the coffee report contract: insert (one per share,anonKey); idempotent
 * dup; count bump; distinct-IP threshold → status='hidden'; rotated-anonKey
 * exploit closed; bad inputs rejected; 404 for removed/unknown shares.
 */
import { describe, expect, test } from 'vitest';
import { POST } from './+server';
import { fakePalateDb } from '$lib/server/palate/fake-d1';
import type { RecipeShareRec } from '$lib/server/palate/fake-d1';

const KEY = (n: number) => `aaaabbbb-cccc-dddd-eeee-${String(n).padStart(12, '0')}`;
const IP = (n: number) => `203.0.113.${n}`;

function seedShare(db: ReturnType<typeof fakePalateDb>): RecipeShareRec {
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
    status: 'visible',
    report_count: 0,
    import_count: 0,
    created_at: 1000,
    updated_at: 1000,
  };
  db.shares.push(share);
  return share;
}

function eventFor(body: unknown, db: ReturnType<typeof fakePalateDb>, ip?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (ip) headers['cf-connecting-ip'] = ip;
  return {
    request: new Request('https://shippie.app/api/apps/palate/share/report', {
      method: 'POST',
      body: JSON.stringify(body),
      headers,
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/apps/palate/share/report', () => {
  test('a report inserts and the share stays visible below the threshold', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'inappropriate' }, db, IP(1)));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; hidden: boolean };
    expect(body.ok).toBe(true);
    expect(body.hidden).toBe(false);
    expect(db.reports).toHaveLength(1);
    expect(db.shares[0].status).toBe('visible');
    expect(db.shares[0].report_count).toBe(1);
  });

  test('repeat reports from the same (shareId, anonKey) are idempotent', async () => {
    const db = fakePalateDb();
    seedShare(db);
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(db.reports).toHaveLength(1);
    expect(db.shares[0].report_count).toBe(1);
  });

  test('auto-hides when 4 distinct IPs report (PALATE_REPORT_HIDE_THRESHOLD)', async () => {
    const db = fakePalateDb();
    seedShare(db);
    for (let i = 1; i <= 3; i++) {
      const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(i), reason: 'spam' }, db, IP(i)));
      expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    }
    expect(db.shares[0].status).toBe('visible');
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(4), reason: 'spam' }, db, IP(4)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(true);
    expect(db.shares[0].status).toBe('hidden');
    expect(db.shares[0].report_count).toBe(4);
  });

  test('rotated anonKeys from ONE IP never reach the hide threshold (exploit closed)', async () => {
    const db = fakePalateDb();
    seedShare(db);
    for (let i = 1; i <= 6; i++) {
      const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(i), reason: 'spam' }, db, IP(99)));
      expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    }
    expect(db.reports).toHaveLength(6);
    expect(db.shares[0].status).toBe('visible');
  });

  test('returns hidden:true for already-hidden share without re-hiding', async () => {
    const db = fakePalateDb();
    seedShare(db);
    db.shares[0].status = 'hidden';
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(true);
  });

  test('404 for removed share', async () => {
    const db = fakePalateDb();
    seedShare(db);
    db.shares[0].status = 'removed';
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(res.status).toBe(404);
  });

  test('404 for unknown share', async () => {
    const db = fakePalateDb();
    const res = await POST(eventFor({ shareId: 'ghost', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(res.status).toBe(404);
  });

  test('invalid reason returns 400', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'meh' }, db, IP(1)));
    expect(res.status).toBe(400);
  });

  test('invalid anonKey returns 400', async () => {
    const db = fakePalateDb();
    seedShare(db);
    const res = await POST(eventFor({ shareId: 'share-001', anonKey: 'no', reason: 'spam' }, db, IP(1)));
    expect(res.status).toBe(400);
  });

  test('all four valid reasons are accepted', async () => {
    for (const reason of ['inappropriate', 'spam', 'inaccurate', 'other']) {
      const localDb = fakePalateDb();
      seedShare(localDb);
      const res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason }, localDb, IP(1)));
      expect(res.status).toBe(200);
    }
  });
});
