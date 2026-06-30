/**
 * Tests for GET /api/apps/palate/explore.
 *
 * Covers: tag/q filters; hidden/removed never returned; newest-first ordering;
 * sort=imported ordering with id tiebreaker on heavy 0-count ties; sort-aware
 * cursor pagination (newest vs imported); and the REQUIRED round-trip:
 *   POST /share → GET /explore returns it → import → GET sort=imported ranks it
 *   → report past threshold → GET no longer shows it.
 */
import { describe, expect, test } from 'vitest';
import { GET } from './+server';
import { POST } from '../share/+server';
import { POST as REPORT_POST } from '../share/report/+server';
import { POST as IMPORT_POST } from '../share/import/+server';
import { fakePalateDb } from '$lib/server/palate/fake-d1';
import type { RecipeSharePublic } from './+server';
import type { RecipeShareRec } from '$lib/server/palate/fake-d1';

const ANON = 'aaaabbbb-cccc-dddd-eeee-000000000001';

function getEvent(db: ReturnType<typeof fakePalateDb>, search = '') {
  const url = new URL(`https://shippie.app/api/apps/palate/explore${search}`);
  return {
    request: new Request(url),
    url,
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof GET>[0];
}

function postEvent(body: unknown, db: ReturnType<typeof fakePalateDb>) {
  return {
    request: new Request('https://shippie.app/api/apps/palate/share', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

function seedShare(
  db: ReturnType<typeof fakePalateDb>,
  override: Partial<RecipeShareRec> = {},
): RecipeShareRec {
  const base: RecipeShareRec = {
    id: `id-${db.shares.length + 1}`,
    anon_key: ANON,
    handle: 'Cook',
    kind: 'recipe',
    client_id: `client-${db.shares.length + 1}`,
    title: 'Miso Soup',
    payload: '{}',
    tags: 'japanese,soup',
    servings: 4,
    status: 'visible',
    report_count: 0,
    import_count: 0,
    created_at: 1000 + db.shares.length,
    updated_at: 1000 + db.shares.length,
  };
  const rec = { ...base, ...override };
  db.shares.push(rec);
  return rec;
}

describe('GET /api/apps/palate/explore', () => {
  test('returns visible items newest-first (default sort)', async () => {
    const db = fakePalateDb();
    seedShare(db, { id: 's1', created_at: 1000, client_id: 'c1' });
    seedShare(db, { id: 's2', created_at: 2000, client_id: 'c2' });
    seedShare(db, { id: 's3', created_at: 3000, client_id: 'c3' });

    const res = await GET(getEvent(db));
    const body = (await res.json()) as { items: RecipeSharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['s3', 's2', 's1']);
  });

  test('hidden and removed shares are excluded', async () => {
    const db = fakePalateDb();
    seedShare(db, { id: 'visible', status: 'visible', client_id: 'c1' });
    seedShare(db, { id: 'hidden', status: 'hidden', client_id: 'c2' });
    seedShare(db, { id: 'removed', status: 'removed', client_id: 'c3' });

    const res = await GET(getEvent(db));
    const body = (await res.json()) as { items: RecipeSharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['visible']);
  });

  test('filter by tag (substring on tags)', async () => {
    const db = fakePalateDb();
    seedShare(db, { id: 'jp', tags: 'japanese,soup', client_id: 'c1' });
    seedShare(db, { id: 'it', tags: 'italian,pasta', client_id: 'c2' });

    const res = await GET(getEvent(db, '?tag=italian'));
    const body = (await res.json()) as { items: RecipeSharePublic[] };
    expect(body.items.map((i) => i.id)).toEqual(['it']);
  });

  test('q filter searches title and tags case-insensitively', async () => {
    const db = fakePalateDb();
    seedShare(db, { id: 'miso', title: 'Miso Soup', tags: 'soup', client_id: 'c1' });
    seedShare(db, { id: 'pasta', title: 'Carbonara', tags: 'italian', client_id: 'c2' });

    const byTitle = (await (await GET(getEvent(db, '?q=MISO'))).json()) as { items: RecipeSharePublic[] };
    expect(byTitle.items.map((i) => i.id)).toEqual(['miso']);
    const byTag = (await (await GET(getEvent(db, '?q=italian'))).json()) as { items: RecipeSharePublic[] };
    expect(byTag.items.map((i) => i.id)).toContain('pasta');
  });

  test('sort=imported ranks by import_count desc, id tiebreaker on 0-count ties', async () => {
    const db = fakePalateDb();
    seedShare(db, { id: 'a', import_count: 0, created_at: 5000, client_id: 'c1' });
    seedShare(db, { id: 'b', import_count: 5, created_at: 1000, client_id: 'c2' });
    seedShare(db, { id: 'c', import_count: 0, created_at: 9000, client_id: 'c3' });
    seedShare(db, { id: 'd', import_count: 2, created_at: 2000, client_id: 'c4' });

    const res = await GET(getEvent(db, '?sort=imported'));
    const body = (await res.json()) as { items: RecipeSharePublic[] };
    // b(5) > d(2) > then 0-ties broken by id DESC: 'c' > 'a'
    expect(body.items.map((i) => i.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  test('cursor pagination (newest): nextCursor + second page', async () => {
    const db = fakePalateDb();
    for (let i = 0; i < 22; i++) {
      seedShare(db, { id: `s${i}`, created_at: i * 100, client_id: `c${i}` });
    }
    const page1 = (await (await GET(getEvent(db))).json()) as {
      items: RecipeSharePublic[];
      nextCursor?: string;
    };
    expect(page1.items).toHaveLength(20);
    expect(page1.items[0].id).toBe('s21');
    expect(page1.nextCursor).toBeDefined();

    const page2 = (await (await GET(getEvent(db, `?cursor=${page1.nextCursor}`))).json()) as {
      items: RecipeSharePublic[];
      nextCursor?: string;
    };
    expect(page2.items).toHaveLength(2);
    expect(page2.items.map((i) => i.id)).toEqual(['s1', 's0']);
    expect(page2.nextCursor).toBeUndefined();
  });

  test('cursor pagination (imported): paginates over heavy 0-count ties by id', async () => {
    const db = fakePalateDb();
    // 22 rows, all import_count 0 → ordering is purely id DESC; cursor must page.
    for (let i = 0; i < 22; i++) {
      const idx = String(i).padStart(2, '0');
      seedShare(db, { id: `s${idx}`, import_count: 0, client_id: `c${i}` });
    }
    const page1 = (await (await GET(getEvent(db, '?sort=imported'))).json()) as {
      items: RecipeSharePublic[];
      nextCursor?: string;
    };
    expect(page1.items).toHaveLength(20);
    expect(page1.items[0].id).toBe('s21');
    expect(page1.nextCursor).toBeDefined();

    const page2 = (await (await GET(getEvent(db, `?sort=imported&cursor=${page1.nextCursor}`))).json()) as {
      items: RecipeSharePublic[];
    };
    expect(page2.items.map((i) => i.id)).toEqual(['s01', 's00']);
  });

  test('no DB returns 503', async () => {
    const url = new URL('https://shippie.app/api/apps/palate/explore');
    const res = await GET({ request: new Request(url), url, platform: { env: {} } } as never);
    expect(res.status).toBe(503);
  });

  test('invalid cursor returns 400', async () => {
    const db = fakePalateDb();
    const res = await GET(getEvent(db, '?cursor=notbase64atall!!!'));
    expect(res.status).toBe(400);
  });
});

// ─── REQUIRED ROUND-TRIP INTEGRATION TEST ─────────────────────────────────────
describe('Palate Explore round-trip integration', () => {
  test('POST → explore → import bumps tally + sort=imported → report past threshold hides it', async () => {
    const db = fakePalateDb();

    const shareBody = {
      anonKey: ANON,
      kind: 'recipe',
      clientId: 'rt-recipe-001',
      title: 'Miso Soup',
      handle: 'Cook',
      tags: ['japanese'],
      servings: 4,
      payload: JSON.stringify({ steps: ['boil'] }),
    };
    const postRes = await POST(postEvent(shareBody, db));
    expect(postRes.status).toBe(200);
    const { id } = (await postRes.json()) as { id: string };

    // Seed a second visible recipe so ordering is meaningful.
    seedShare(db, { id: 'other', client_id: 'other-1', import_count: 0, created_at: 500 });

    // explore shows our item.
    const explore1 = (await (await GET(getEvent(db))).json()) as { items: RecipeSharePublic[] };
    expect(explore1.items.map((i) => i.id)).toContain(id);

    // Import from 3 distinct keys → import_count = 3 (idempotent dedup).
    const importEvent = (anonKey: string) =>
      ({
        request: new Request('https://shippie.app/api/apps/palate/share/import', {
          method: 'POST',
          body: JSON.stringify({ shareId: id, anonKey }),
          headers: { 'content-type': 'application/json' },
        }),
        platform: { env: { DB: db } },
      }) as unknown as Parameters<typeof IMPORT_POST>[0];
    for (let i = 1; i <= 3; i++) {
      const res = await IMPORT_POST(importEvent(`importer-${i}-key-0000000000`));
      expect(res.status).toBe(200);
    }
    // Duplicate import from an existing key is a no-op for the tally.
    await IMPORT_POST(importEvent('importer-1-key-0000000000'));
    expect(db.shares.find((s) => s.id === id)!.import_count).toBe(3);

    // sort=imported now ranks our recipe first.
    const byImported = (await (await GET(getEvent(db, '?sort=imported'))).json()) as {
      items: RecipeSharePublic[];
    };
    expect(byImported.items[0].id).toBe(id);

    // Report from 4 distinct IPs → auto-hide.
    const reportEvent = (ip: string, anonKey: string) =>
      ({
        request: new Request('https://shippie.app/api/apps/palate/share/report', {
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

    const explore3 = (await (await GET(getEvent(db))).json()) as { items: RecipeSharePublic[] };
    expect(explore3.items.map((i) => i.id)).not.toContain(id);
  });
});
