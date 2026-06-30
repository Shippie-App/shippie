import { describe, expect, test } from 'vitest';
import { POST } from './+server';
import { fakeCannonDb, type TakeRec } from '$lib/server/cannon/fake-d1';

const KEY = (n: number) => `aaaaaaaa-bbbb-cccc-dddd-${String(n).padStart(12, '0')}`;
const IP = (n: number) => `203.0.113.${n}`;

function takeSeed(): TakeRec[] {
  return [
    { id: 't1', handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: 'spicy', up: 2, down: 0, created_at: 1000, status: 'visible', report_count: 0 },
  ];
}

function eventFor(body: unknown, db: ReturnType<typeof fakeCannonDb>, ip?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  // cf-connecting-ip is what clientKey() reads; absent => 'local' sentinel.
  if (ip) headers['cf-connecting-ip'] = ip;
  return {
    request: new Request('https://shippie.app/api/cannon/reports', {
      method: 'POST',
      body: JSON.stringify(body),
      headers,
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('/api/cannon/reports', () => {
  test('a report records and the take stays visible below the threshold', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    const res = await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'abuse' }, db, IP(1)));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0].reporter_ip).toBe(IP(1));
    expect(db.takes[0].status).toBe('visible');
    expect(db.takes[0].report_count).toBe(1);
  });

  test('repeat reports from the same key are idempotent', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'abuse' }, db, IP(1)));
    await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'spam' }, db, IP(1)));
    expect(db.reports).toHaveLength(1);
    expect(db.takes[0].report_count).toBe(1);
  });

  test('the take auto-hides only when distinct IPs reach the threshold (4)', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    let res = await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'abuse' }, db, IP(1)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    res = await POST(eventFor({ takeId: 't1', anonKey: KEY(2), reason: 'abuse' }, db, IP(2)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    res = await POST(eventFor({ takeId: 't1', anonKey: KEY(3), reason: 'spam' }, db, IP(3)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    expect(db.takes[0].status).toBe('visible');
    // 4th distinct IP crosses REPORT_HIDE_THRESHOLD.
    res = await POST(eventFor({ takeId: 't1', anonKey: KEY(4), reason: 'abuse' }, db, IP(4)));
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(true);
    expect(db.takes[0].status).toBe('hidden');
    expect(db.takes[0].report_count).toBe(4);
  });

  test('rotated anonKeys from ONE IP never reach the hide threshold (exploit closed)', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    // One actor clears localStorage to mint 6 fresh anonKeys — all from one IP.
    for (let i = 1; i <= 6; i++) {
      const res = await POST(eventFor({ takeId: 't1', anonKey: KEY(i), reason: 'abuse' }, db, IP(99)));
      expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    }
    // 6 distinct keys recorded, but only one IP — never hidden.
    expect(db.reports).toHaveLength(6);
    expect(db.takes[0].status).toBe('visible');
  });

  test('the distinct-IP count drives the hide gate, not the raw report rows', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    // Two IPs, three keys: IP(1) reports twice (two keys), IP(2) once.
    await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'abuse' }, db, IP(1)));
    await POST(eventFor({ takeId: 't1', anonKey: KEY(2), reason: 'abuse' }, db, IP(1)));
    const res = await POST(eventFor({ takeId: 't1', anonKey: KEY(3), reason: 'spam' }, db, IP(2)));
    // 3 rows, but only 2 distinct IPs — below the threshold of 4.
    expect(db.reports).toHaveLength(3);
    expect(((await res.json()) as { hidden: boolean }).hidden).toBe(false);
    expect(db.takes[0].status).toBe('visible');
  });

  test('rejects bad reason, bad key, unknown take', async () => {
    const db = fakeCannonDb({ takes: takeSeed() });
    expect((await POST(eventFor({ takeId: 't1', anonKey: KEY(1), reason: 'meh' }, db, IP(1)))).status).toBe(400);
    expect((await POST(eventFor({ takeId: 't1', anonKey: 'no', reason: 'abuse' }, db, IP(1)))).status).toBe(400);
    expect((await POST(eventFor({ takeId: 'ghost', anonKey: KEY(1), reason: 'abuse' }, db, IP(1)))).status).toBe(404);
  });
});
