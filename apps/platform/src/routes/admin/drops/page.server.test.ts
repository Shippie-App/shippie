import { describe, expect, it } from 'vitest';
import { actions, load, type AdminDropsData } from './+page.server';

interface DropState {
  id: string;
  state: string;
  collection_id?: string | null;
}

interface CollectionSeed {
  id: string;
  owner_user_id?: string | null;
  kind?: string;
  state?: string;
  expires_at?: string | null;
  created_at?: string | null;
  submission_count?: number;
}

// Every SQL string the fake interprets is captured so a test can assert the
// content-boundary: no query ever SELECTs a submission blob.
const executedSql: string[] = [];

/**
 * Minimal D1-shaped fake supporting the queries the admin load + suspend/delete
 * actions (and the suspendDrop service they call) issue.
 */
function fakeDb(
  seed: {
    drops?: DropState[];
    reports?: Array<{ drop_id: string; status: string }>;
    collections?: CollectionSeed[];
  } = {},
) {
  const drops = new Map<string, DropState>((seed.drops ?? []).map((d) => [d.id, { ...d }]));
  const reports = (seed.reports ?? []).map((r) => ({ ...r }));
  const collections = new Map<string, Required<CollectionSeed>>(
    (seed.collections ?? []).map((c) => [
      c.id,
      {
        id: c.id,
        owner_user_id: c.owner_user_id ?? null,
        kind: c.kind ?? 'card',
        state: c.state ?? 'open',
        expires_at: c.expires_at ?? '2099-01-01T00:00:00Z',
        created_at: c.created_at ?? '2026-06-16T00:00:00Z',
        submission_count: c.submission_count ?? 0,
      },
    ]),
  );

  const db = {
    drops,
    reports,
    collections,
    prepare(sql: string) {
      executedSql.push(sql);
      const stmt = {
        _args: [] as unknown[],
        bind(...args: unknown[]) {
          stmt._args = args;
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          // open drop-report COUNT for the operations-page cross-link badge.
          if (sql.includes('COUNT(*) AS c FROM drop_reports')) {
            return { c: reports.filter((r) => r.status === 'open').length } as T;
          }
          // collection_id lookup for cascade.
          if (sql.includes('SELECT collection_id FROM drops')) {
            const id = stmt._args[0] as string;
            return { collection_id: drops.get(id)?.collection_id ?? null } as T;
          }
          // adminCollectionStats submission COUNT.
          if (sql.includes('COUNT(*) AS c FROM collection_submissions')) {
            let total = 0;
            for (const c of collections.values()) total += c.submission_count;
            return { c: total } as T;
          }
          // adminCollectionStats by-state.
          if (sql.includes('FROM collections') && sql.includes('SUM(CASE')) {
            const list = [...collections.values()];
            return {
              total: list.length,
              open: list.filter((c) => c.state === 'open').length,
              closed: list.filter((c) => c.state === 'closed').length,
              expired: list.filter((c) => c.state === 'expired').length,
              suspended: list.filter((c) => c.state === 'suspended').length,
              last_24h: 0,
            } as T;
          }
          // suspendCollection/unsuspendCollection state lookup.
          if (sql.includes('SELECT id, state FROM collections')) {
            const c = collections.get(stmt._args[0] as string);
            return (c ? { id: c.id, state: c.state } : null) as T | null;
          }
          if (sql.includes('FROM drops') && sql.includes('state')) {
            const id = stmt._args[0] as string;
            const row = drops.get(id);
            return (row ?? null) as T | null;
          }
          if (sql.includes('COUNT(*)') && sql.includes('FROM drops')) {
            return { total: drops.size } as T;
          }
          return null as T | null;
        },
        async all<T>(): Promise<{ results: T[] }> {
          if (sql.includes('FROM drop_reports')) {
            const open = reports
              .filter((r) => r.status === 'open')
              .map((r) => ({
                id: `rep-${r.drop_id}`,
                drop_id: r.drop_id,
                reason: 'phishing',
                detail: null,
                created_at: '2026-06-16T00:00:00Z',
                drop_title: drops.get(r.drop_id)?.id ?? null,
                drop_state: drops.get(r.drop_id)?.state ?? null,
              }));
            return { results: open as T[] };
          }
          // Unified cards & collections traffic join.
          if (sql.includes('FROM drops d') && sql.includes('JOIN collections c')) {
            const rows = [...drops.values()]
              .filter((d) => d.collection_id && collections.has(d.collection_id))
              .map((d) => {
                const c = collections.get(d.collection_id as string)!;
                return {
                  drop_id: d.id,
                  drop_title: null,
                  drop_state: d.state,
                  collection_id: c.id,
                  owner_user_id: c.owner_user_id,
                  kind: c.kind,
                  collection_state: c.state,
                  expires_at: c.expires_at,
                  created_at: c.created_at,
                  response_count: c.submission_count,
                };
              });
            return { results: rows as T[] };
          }
          if (sql.includes('FROM drops')) {
            return { results: [...drops.values()] as T[] };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes("UPDATE drops SET state = 'suspended'")) {
            const id = stmt._args[stmt._args.length - 1] as string;
            const row = drops.get(id);
            if (row) row.state = 'suspended';
          }
          if (sql.includes("UPDATE drops SET state = 'deleted'")) {
            const id = stmt._args[stmt._args.length - 1] as string;
            const row = drops.get(id);
            if (row) row.state = 'deleted';
          }
          if (sql.includes("UPDATE collections SET state = 'suspended'")) {
            const c = collections.get(stmt._args[0] as string);
            if (c) c.state = 'suspended';
          }
          if (sql.includes("UPDATE collections SET state = 'open'")) {
            const c = collections.get(stmt._args[0] as string);
            if (c && c.state === 'suspended') c.state = 'open';
          }
          if (sql.includes("UPDATE collections SET state = 'expired'")) {
            // force-expire binds (timestamp, id) → id is the LAST arg.
            const c = collections.get(stmt._args[stmt._args.length - 1] as string);
            if (c) c.state = 'expired';
          }
          if (sql.includes('UPDATE collections SET expires_at')) {
            const c = collections.get(stmt._args[stmt._args.length - 1] as string);
            if (c) {
              c.expires_at = stmt._args[0] as string;
              if (c.state === 'expired') c.state = 'open';
            }
          }
          if (sql.includes('UPDATE drop_reports')) {
            const dropId = stmt._args[0] as string;
            const newStatus = sql.includes("'actioned'") ? 'actioned' : 'resolved';
            for (const r of reports) {
              if (r.drop_id === dropId && r.status === 'open') r.status = newStatus;
            }
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
  return db;
}

function fakeCache() {
  const store = new Map<string, string>();
  return {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
  };
}

function adminEvent(
  db: ReturnType<typeof fakeDb>,
  cache: ReturnType<typeof fakeCache>,
  form?: Record<string, string>,
) {
  const body = new URLSearchParams(form ?? {});
  return {
    locals: { user: { id: 'admin-1', email: 'a@b.c', username: 'admin', displayName: 'Admin', isAdmin: true } },
    url: new URL('https://shippie.app/admin/drops'),
    platform: { env: { DB: db, CACHE: cache } },
    request: new Request('https://shippie.app/admin/drops', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }),
  } as never;
}

describe('admin/drops load', () => {
  it('returns the open report COUNT (queue moved to the unified inbox) and stats shape', async () => {
    const db = fakeDb({
      drops: [{ id: 'drp-aaaaaaaaaaaa', state: 'live' }],
      reports: [{ drop_id: 'drp-aaaaaaaaaaaa', status: 'open' }],
    });
    const cache = fakeCache();
    const data = (await load(adminEvent(db, cache))) as AdminDropsData;
    expect(data.openReportCount).toBe(1);
    expect(data.stats).toBeDefined();
  });
});

describe('admin/drops suspend action', () => {
  it('suspends the drop and actions its open reports', async () => {
    const db = fakeDb({
      drops: [{ id: 'drp-bbbbbbbbbbbb', state: 'live' }],
      reports: [{ drop_id: 'drp-bbbbbbbbbbbb', status: 'open' }],
    });
    const cache = fakeCache();
    const res = await actions.suspend(adminEvent(db, cache, { id: 'drp-bbbbbbbbbbbb', reason: 'report:phishing' }));
    expect(res).toMatchObject({ ok: true });
    expect(db.drops.get('drp-bbbbbbbbbbbb')?.state).toBe('suspended');
    expect(db.reports.every((r) => r.status === 'actioned')).toBe(true);
  });

  it('rejects a missing id with 400', async () => {
    const db = fakeDb();
    const cache = fakeCache();
    const res = await actions.suspend(adminEvent(db, cache, {}));
    expect((res as { status: number }).status).toBe(400);
  });
});

describe('admin/drops delete action', () => {
  it('marks the drop deleted and resolves its open reports', async () => {
    const db = fakeDb({
      drops: [{ id: 'drp-cccccccccccc', state: 'live' }],
      reports: [{ drop_id: 'drp-cccccccccccc', status: 'open' }],
    });
    const cache = fakeCache();
    const res = await actions.delete(adminEvent(db, cache, { id: 'drp-cccccccccccc' }));
    expect(res).toMatchObject({ ok: true });
    expect(db.drops.get('drp-cccccccccccc')?.state).toBe('deleted');
    expect(db.reports.every((r) => r.status === 'resolved')).toBe(true);
  });
});

function nonAdminEvent(db: ReturnType<typeof fakeDb>, cache: ReturnType<typeof fakeCache>) {
  return {
    locals: { user: { id: 'u-1', email: 'u@b.c', username: 'u', displayName: 'U', isAdmin: false } },
    url: new URL('https://shippie.app/admin/drops'),
    platform: { env: { DB: db, CACHE: cache } },
    request: new Request('https://shippie.app/admin/drops'),
  } as never;
}

describe('admin/drops cards & collections traffic', () => {
  it('returns the unified traffic shape with response COUNTS and reader flag', async () => {
    const db = fakeDb({
      drops: [
        { id: 'drp-dddddddddddd', state: 'live', collection_id: 'col-aaaaaaaaaaaa' },
        // A drop with no collection link must NOT appear in the traffic rows.
        { id: 'drp-eeeeeeeeeeee', state: 'live', collection_id: null },
      ],
      collections: [
        { id: 'col-aaaaaaaaaaaa', owner_user_id: 'admin-1', state: 'open', submission_count: 7 },
      ],
    });
    const cache = fakeCache();
    const data = (await load(adminEvent(db, cache))) as AdminDropsData;

    expect(data.cardsTraffic.rows).toHaveLength(1);
    const row = data.cardsTraffic.rows[0];
    expect(row).toMatchObject({
      dropId: 'drp-dddddddddddd',
      collectionId: 'col-aaaaaaaaaaaa',
      responseCount: 7,
      collectionState: 'open',
    });
    // admin-1 owns this collection → named-reader path surfaced honestly.
    expect(row.adminIsReader).toBe(true);
    expect(data.cardsTraffic.activity).toMatchObject({ created: 1, live: 1 });
    expect(data.cardsTraffic.collectionStats.totalSubmissions).toBe(7);
  });

  it('flags adminIsReader=false when the admin does not own the collection', async () => {
    const db = fakeDb({
      drops: [{ id: 'drp-ffffffffffff', state: 'live', collection_id: 'col-bbbbbbbbbbbb' }],
      collections: [{ id: 'col-bbbbbbbbbbbb', owner_user_id: 'someone-else', submission_count: 2 }],
    });
    const cache = fakeCache();
    const data = (await load(adminEvent(db, cache))) as AdminDropsData;
    expect(data.cardsTraffic.rows[0].adminIsReader).toBe(false);
  });

  it('NEVER selects submission blob content — only COUNTs', () => {
    // executedSql accumulates every prepared SQL string across the suite. The
    // zero-knowledge boundary: any query touching collection_submissions must
    // be a COUNT, never a SELECT of the blob column.
    const submissionQueries = executedSql.filter((s) => s.includes('collection_submissions'));
    expect(submissionQueries.length).toBeGreaterThan(0);
    for (const sql of submissionQueries) {
      expect(sql).not.toMatch(/SELECT[\s\S]*\bblob\b/i);
      expect(sql.toLowerCase()).toContain('count(');
    }
  });

  it('blocks a non-admin load with 404', async () => {
    const db = fakeDb();
    const cache = fakeCache();
    await expect(load(nonAdminEvent(db, cache))).rejects.toMatchObject({ status: 404 });
  });
});

describe('admin/drops collection lifecycle actions', () => {
  it('suspends a collection-backed card from the cards panel', async () => {
    const db = fakeDb({ collections: [{ id: 'col-cccccccccccc', state: 'open' }] });
    const cache = fakeCache();
    const res = await actions['suspend-collection'](
      adminEvent(db, cache, { collectionId: 'col-cccccccccccc' }),
    );
    expect(res).toMatchObject({ ok: true });
    expect(db.collections.get('col-cccccccccccc')?.state).toBe('suspended');
  });

  it('unsuspends a collection', async () => {
    const db = fakeDb({ collections: [{ id: 'col-dddddddddddd', state: 'suspended' }] });
    const cache = fakeCache();
    const res = await actions['unsuspend-collection'](
      adminEvent(db, cache, { collectionId: 'col-dddddddddddd' }),
    );
    expect(res).toMatchObject({ ok: true });
    expect(db.collections.get('col-dddddddddddd')?.state).toBe('open');
  });

  it('force-expires a collection', async () => {
    const db = fakeDb({ collections: [{ id: 'col-eeeeeeeeeeee', state: 'open' }] });
    const cache = fakeCache();
    const res = await actions['force-expire'](
      adminEvent(db, cache, { collectionId: 'col-eeeeeeeeeeee' }),
    );
    expect(res).toMatchObject({ ok: true });
    expect(db.collections.get('col-eeeeeeeeeeee')?.state).toBe('expired');
  });

  it('extends a collection TTL and reopens an expired one', async () => {
    const db = fakeDb({ collections: [{ id: 'col-ffffffffffff', state: 'expired' }] });
    const cache = fakeCache();
    const res = await actions['extend-ttl'](
      adminEvent(db, cache, { collectionId: 'col-ffffffffffff', days: '14' }),
    );
    expect(res).toMatchObject({ ok: true });
    expect(db.collections.get('col-ffffffffffff')?.state).toBe('open');
  });

  it('cascades drop suspend to the linked collection', async () => {
    const db = fakeDb({
      drops: [{ id: 'drp-111111111111', state: 'live', collection_id: 'col-111111111111' }],
      collections: [{ id: 'col-111111111111', state: 'open' }],
    });
    const cache = fakeCache();
    const res = await actions.suspend(adminEvent(db, cache, { id: 'drp-111111111111' }));
    expect(res).toMatchObject({ ok: true });
    expect(db.collections.get('col-111111111111')?.state).toBe('suspended');
  });

  it('rejects a missing collection id with 400', async () => {
    const db = fakeDb();
    const cache = fakeCache();
    const res = await actions['suspend-collection'](adminEvent(db, cache, {}));
    expect((res as { status: number }).status).toBe(400);
  });
});
