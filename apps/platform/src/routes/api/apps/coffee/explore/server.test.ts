/**
 * Tests for GET /api/apps/coffee/explore.
 *
 * Covers: process/origin/q/kind filters; hidden/removed never returned;
 * newest-first ordering; cursor pagination; and the REQUIRED round-trip:
 *   POST /share → GET /explore returns it → re-POST → GET shows ONE updated
 *   row → report past threshold → GET no longer shows it.
 */
import { describe, expect, test } from 'vitest';
import { GET } from './+server';
import { POST } from '../share/+server';
import { POST as REPORT_POST } from '../share/report/+server';
import { fakeCoffeeDb } from '$lib/server/coffee/fake-d1';
import type { SharePublic } from './+server';

const ANON = 'aaaabbbb-cccc-dddd-eeee-000000000001';
const ANON_B = 'aaaabbbb-cccc-dddd-eeee-000000000002';

function getEvent(db: ReturnType<typeof fakeCoffeeDb>, search = '') {
  const url = new URL(`https://shippie.app/api/apps/coffee/explore${search}`);
  return {
    request: new Request(url),
    url,
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof GET>[0];
}

function postEvent(body: unknown, db: ReturnType<typeof fakeCoffeeDb>) {
  return {
    request: new Request('https://shippie.app/api/apps/coffee/share', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

function seedShare(
  db: ReturnType<typeof fakeCoffeeDb>,
  override: Partial<import('$lib/server/coffee/fake-d1').ShareRec> = {},
) {
  const base: import('$lib/server/coffee/fake-d1').ShareRec = {
    id: `id-${db.shares.length + 1}`,
    anon_key: ANON,
    handle: 'TestUser',
    kind: 'bag',
    client_id: `client-${db.shares.length + 1}`,
    title: 'Ethiopia Yirgacheffe',
    process: 'washed',
    origin: 'Ethiopia',
    payload: '{}',
    status: 'visible',
    report_count: 0,
    created_at: 1000 + db.shares.length,
    updated_at: 1000 + db.shares.length,
  };
  const rec = { ...base, ...override };
  db.shares.push(rec);
  return rec;
}

describe('GET /api/apps/coffee/explore', () => {
  test('returns visible items newest-first', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 's1', created_at: 1000, updated_at: 1000, client_id: 'c1' });
    seedShare(db, { id: 's2', created_at: 2000, updated_at: 2000, client_id: 'c2' });
    seedShare(db, { id: 's3', created_at: 3000, updated_at: 3000, client_id: 'c3' });

    const res = await GET(getEvent(db));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['s3', 's2', 's1']);
  });

  test('hidden shares are excluded', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'visible', status: 'visible', client_id: 'c1' });
    seedShare(db, { id: 'hidden', status: 'hidden', client_id: 'c2' });
    seedShare(db, { id: 'removed', status: 'removed', client_id: 'c3' });

    const res = await GET(getEvent(db));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['visible']);
  });

  test('filter by process', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'w', process: 'washed', client_id: 'c1' });
    seedShare(db, { id: 'n', process: 'natural', client_id: 'c2' });

    const res = await GET(getEvent(db, '?process=washed'));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['w']);
  });

  test('filter by origin', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'eth', origin: 'Ethiopia', client_id: 'c1' });
    seedShare(db, { id: 'col', origin: 'Colombia', client_id: 'c2' });

    const res = await GET(getEvent(db, '?origin=Ethiopia'));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe('eth');
  });

  test('filter by kind', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'bag-1', kind: 'bag', client_id: 'c1' });
    seedShare(db, { id: 'rec-1', kind: 'recipe', client_id: 'c2' });
    seedShare(db, { id: 'sco-1', kind: 'score', client_id: 'c3' });

    const res = await GET(getEvent(db, '?kind=recipe'));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['rec-1']);
  });

  test('q filter searches title case-insensitively', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'y', title: 'Ethiopia Yirgacheffe', client_id: 'c1' });
    seedShare(db, { id: 'k', title: 'Kenya AA', client_id: 'c2' });

    const res = await GET(getEvent(db, '?q=YIRG'));
    const body = (await res.json()) as { items: SharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['y']);
  });

  test('q filter searches process and origin too', async () => {
    const db = fakeCoffeeDb();
    seedShare(db, { id: 'nat', process: 'Natural', title: 'Unknown', client_id: 'c1' });
    seedShare(db, { id: 'col', origin: 'Colombia', title: 'Other', client_id: 'c2' });
    seedShare(db, { id: 'meh', process: 'washed', origin: 'Ethiopia', title: 'Different', client_id: 'c3' });

    const natRes = await GET(getEvent(db, '?q=natural'));
    expect(((await natRes.json()) as { items: SharePublic[] }).items.map((i) => i.id)).toContain('nat');

    const colRes = await GET(getEvent(db, '?q=colombia'));
    expect(((await colRes.json()) as { items: SharePublic[] }).items.map((i) => i.id)).toContain('col');
  });

  test('cursor pagination: nextCursor present when more rows exist', async () => {
    const db = fakeCoffeeDb();
    // Seed 22 items (EXPLORE_PAGE is 20 → should produce nextCursor)
    for (let i = 0; i < 22; i++) {
      seedShare(db, { id: `s${i}`, created_at: i * 100, updated_at: i * 100, client_id: `c${i}` });
    }

    const res = await GET(getEvent(db));
    const body = (await res.json()) as { items: SharePublic[]; nextCursor?: string };
    expect(body.items).toHaveLength(20);
    expect(body.nextCursor).toBeDefined();
    // Newest 20 items: s21 down to s2
    expect(body.items[0].id).toBe('s21');
    expect(body.items[19].id).toBe('s2');
  });

  test('second page via cursor returns remaining items', async () => {
    const db = fakeCoffeeDb();
    for (let i = 0; i < 22; i++) {
      seedShare(db, { id: `s${i}`, created_at: i * 100, updated_at: i * 100, client_id: `c${i}` });
    }

    const page1 = (await (await GET(getEvent(db))).json()) as {
      items: SharePublic[];
      nextCursor?: string;
    };
    const cursor = page1.nextCursor!;

    const page2 = (await (await GET(getEvent(db, `?cursor=${cursor}`))).json()) as {
      items: SharePublic[];
      nextCursor?: string;
    };
    expect(page2.items).toHaveLength(2); // 2 remaining
    expect(page2.nextCursor).toBeUndefined();
    expect(page2.items[0].id).toBe('s1');
    expect(page2.items[1].id).toBe('s0');
  });

  test('no DB returns 503', async () => {
    const url = new URL('https://shippie.app/api/apps/coffee/explore');
    const res = await GET({
      request: new Request(url),
      url,
      platform: { env: {} },
    } as never);
    expect(res.status).toBe(503);
  });

  test('invalid cursor returns 400', async () => {
    const db = fakeCoffeeDb();
    const res = await GET(getEvent(db, '?cursor=notbase64atall!!!'));
    expect(res.status).toBe(400);
  });
});

// ─── REQUIRED ROUND-TRIP INTEGRATION TEST ─────────────────────────────────────
describe('Coffee Explore round-trip integration', () => {
  test('POST → explore shows it → re-POST → explore shows ONE updated row → report past threshold → explore hides it', async () => {
    const db = fakeCoffeeDb();
    const REPORT_REASONS = ['inappropriate', 'spam', 'inaccurate', 'other'];

    // 1. POST /share — create a bag share.
    const shareBody = {
      anonKey: ANON,
      kind: 'bag',
      clientId: 'rt-bag-001',
      title: 'Ethiopia Yirgacheffe',
      process: 'washed',
      origin: 'Ethiopia',
      payload: JSON.stringify({ roaster: 'Onyx', rating: 92 }),
    };
    const postRes = await POST(postEvent(shareBody, db));
    expect(postRes.status).toBe(200);
    const { id } = (await postRes.json()) as { id: string };

    // 2. GET /explore — our item appears.
    const exploreRes1 = await GET(getEvent(db));
    const explore1 = (await exploreRes1.json()) as { items: SharePublic[] };
    expect(explore1.items).toHaveLength(1);
    expect(explore1.items[0].id).toBe(id);
    expect(explore1.items[0].title).toBe('Ethiopia Yirgacheffe');

    // 3. Re-POST same (anonKey, kind, clientId) with updated title.
    const updatedBody = { ...shareBody, title: 'Ethiopia Yirgacheffe — Natural Process' };
    const repostRes = await POST(postEvent(updatedBody, db));
    const reposted = (await repostRes.json()) as { id: string };
    expect(reposted.id).toBe(id); // same stable id

    // 4. GET /explore — still only ONE row, with the updated title.
    const exploreRes2 = await GET(getEvent(db));
    const explore2 = (await exploreRes2.json()) as { items: SharePublic[] };
    expect(explore2.items).toHaveLength(1);
    expect(explore2.items[0].title).toBe('Ethiopia Yirgacheffe — Natural Process');

    // 5. Report the share through the REAL report route from 4 distinct IPs to
    //    cross the auto-hide threshold (drives INSERT + DISTINCT-IP count + hide).
    const reportEvent = (ip: string, anonKey: string) =>
      ({
        request: new Request('https://shippie.app/api/apps/coffee/share/report', {
          method: 'POST',
          body: JSON.stringify({ shareId: id, anonKey, reason: 'inappropriate' }),
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        }),
        platform: { env: { DB: db } },
      }) as unknown as Parameters<typeof REPORT_POST>[0];
    for (let i = 1; i <= 4; i++) {
      const res = await REPORT_POST(reportEvent(`203.0.113.${i}`, `reporter-${i}-key-000000000000`));
      expect(res.status).toBe(200);
    }

    // 6. GET /explore — the now auto-hidden item no longer appears.
    const exploreRes3 = await GET(getEvent(db));
    const explore3 = (await exploreRes3.json()) as { items: SharePublic[] };
    expect(explore3.items).toHaveLength(0);
  });
});
