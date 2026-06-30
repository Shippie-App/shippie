/**
 * Tests for POST /api/apps/coffee/share/report.
 *
 * Covers: insert (one per share,anonKey); idempotent dup; count bump; threshold
 * → status='hidden'; rotated-anonKey exploit closed; bad inputs rejected.
 */
import { describe, expect, test } from 'vitest';
import { POST } from './+server';
import { fakeCoffeeDb } from '$lib/server/coffee/fake-d1';
import type { ShareRec } from '$lib/server/coffee/fake-d1';

const KEY = (n: number) => `aaaabbbb-cccc-dddd-eeee-${String(n).padStart(12, '0')}`;
const IP = (n: number) => `203.0.113.${n}`;

function seedShare(db: ReturnType<typeof fakeCoffeeDb>): ShareRec {
  const share: ShareRec = {
    id: 'share-001',
    anon_key: KEY(0),
    handle: 'TestUser',
    kind: 'bag',
    client_id: 'c-001',
    title: 'Ethiopia Yirgacheffe',
    process: 'washed',
    origin: 'Ethiopia',
    payload: '{}',
    status: 'visible',
    report_count: 0,
    created_at: 1000,
    updated_at: 1000,
  };
  db.shares.push(share);
  return share;
}

function eventFor(
  body: unknown,
  db: ReturnType<typeof fakeCoffeeDb>,
  ip?: string,
) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (ip) headers['cf-connecting-ip'] = ip;
  return {
    request: new Request('https://shippie.app/api/apps/coffee/share/report', {
      method: 'POST',
      body: JSON.stringify(body),
      headers,
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/apps/coffee/share/report', () => {
  test('a report inserts and the share stays visible below the threshold', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    const res = await POST(
      eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'inappropriate' }, db, IP(1)),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; hidden: boolean };
    expect(body.ok).toBe(true);
    expect(body.hidden).toBe(false);
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0].reporter_ip).toBe(IP(1));
    expect(db.shares[0].status).toBe('visible');
    expect(db.shares[0].report_count).toBe(1);
  });

  test('repeat reports from the same (shareId, anonKey) are idempotent', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(db.reports).toHaveLength(1);
    expect(db.shares[0].report_count).toBe(1);
  });

  test('auto-hides when 4 distinct IPs report (COFFEE_REPORT_HIDE_THRESHOLD)', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);

    let res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);

    res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(2), reason: 'spam' }, db, IP(2)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);

    res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(3), reason: 'spam' }, db, IP(3)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    expect(db.shares[0].status).toBe('visible');

    // 4th distinct IP crosses the threshold.
    res = await POST(eventFor({ shareId: 'share-001', anonKey: KEY(4), reason: 'spam' }, db, IP(4)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(true);
    expect(db.shares[0].status).toBe('hidden');
    expect(db.shares[0].report_count).toBe(4);
  });

  test('rotated anonKeys from ONE IP never reach the hide threshold (exploit closed)', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    // 6 distinct keys, all from the same IP — never hidden.
    for (let i = 1; i <= 6; i++) {
      const res = await POST(
        eventFor({ shareId: 'share-001', anonKey: KEY(i), reason: 'spam' }, db, IP(99)),
      );
      expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    }
    expect(db.reports).toHaveLength(6);
    expect(db.shares[0].status).toBe('visible');
  });

  test('report_count reflects distinct keys not distinct IPs (raw rows)', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    // 3 keys from 2 IPs; 3 report rows; only 2 distinct IPs; not hidden.
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(2), reason: 'spam' }, db, IP(1)));
    await POST(eventFor({ shareId: 'share-001', anonKey: KEY(3), reason: 'spam' }, db, IP(2)));
    expect(db.reports).toHaveLength(3);
    expect(db.shares[0].report_count).toBe(3);
    expect(db.shares[0].status).toBe('visible');
  });

  test('returns hidden:true for already-hidden share without re-hiding', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    db.shares[0].status = 'hidden';
    const res = await POST(
      eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)),
    );
    const body = (await res.json()) as { hidden: boolean };
    expect(body.hidden).toBe(true);
  });

  test('404 for removed share', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    db.shares[0].status = 'removed';
    const res = await POST(
      eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'spam' }, db, IP(1)),
    );
    expect(res.status).toBe(404);
  });

  test('404 for unknown share', async () => {
    const db = fakeCoffeeDb();
    const res = await POST(
      eventFor({ shareId: 'ghost-share', anonKey: KEY(1), reason: 'spam' }, db, IP(1)),
    );
    expect(res.status).toBe(404);
  });

  test('invalid reason returns 400', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    const res = await POST(
      eventFor({ shareId: 'share-001', anonKey: KEY(1), reason: 'meh' }, db, IP(1)),
    );
    expect(res.status).toBe(400);
  });

  test('invalid anonKey returns 400', async () => {
    const db = fakeCoffeeDb();
    seedShare(db);
    const res = await POST(
      eventFor({ shareId: 'share-001', anonKey: 'no', reason: 'spam' }, db, IP(1)),
    );
    expect(res.status).toBe(400);
  });

  test('all four valid reasons are accepted', async () => {
    const db = fakeCoffeeDb();
    // Seed one share per reason to avoid hitting the hide threshold.
    for (const reason of ['inappropriate', 'spam', 'inaccurate', 'other']) {
      const localDb = fakeCoffeeDb();
      seedShare(localDb);
      const res = await POST(
        eventFor({ shareId: 'share-001', anonKey: KEY(1), reason }, localDb, IP(1)),
      );
      expect(res.status).toBe(200);
    }
  });
});
