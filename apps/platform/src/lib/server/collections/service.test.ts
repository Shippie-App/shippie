import { describe, expect, it } from 'vitest';
import {
  createCollection,
  readCollection,
  submitToCollection,
  suspendCollection,
  purgeSubmission,
  purgeExpiredCollections,
  adminCollectionStats,
  adminListCollections,
} from './service';

const FAR_FUTURE = '2099-01-01T00:00:00.000Z';

interface FakeCollection {
  id: string;
  owner_user_id: string | null;
  kind: string;
  read_token_hash: string;
  opens_at: string | null;
  closes_at: string | null;
  expires_at: string;
  max_per_submitter: number | null;
  max_total: number | null;
  state: string;
  prompt: string | null;
  fields: string | null;
  reply_cta: string | null;
  created_at: string;
}

interface FakeSubmission {
  id: string;
  collection_id: string;
  blob: string;
  submitter_hash: string | null;
  created_at: string;
}

/**
 * Mutable fake D1 modelling the two collection tables. Pattern mirrors
 * drops/service.suspend.test.ts — a stateful store interpreting the SQL the
 * service issues, so we exercise the real lifecycle/abuse gates.
 */
function fakeDb() {
  const collections: FakeCollection[] = [];
  const submissions: FakeSubmission[] = [];

  function statement(sql: string, args: unknown[]) {
    const s = sql.replace(/\s+/g, ' ').trim();
    return {
      first: async () => {
        if (s.startsWith('SELECT id, owner_user_id, kind, read_token_hash')) {
          return collections.find((c) => c.id === args[0]) ?? null;
        }
        if (s.startsWith('SELECT id, state FROM collections')) {
          const c = collections.find((c) => c.id === args[0]);
          return c ? { id: c.id, state: c.state } : null;
        }
        if (s.includes('COUNT(*) AS c FROM collection_submissions')) {
          let rows = submissions.filter((sub) => sub.collection_id === args[0]);
          if (s.includes('AND submitter_hash = ?')) {
            rows = rows.filter((sub) => sub.submitter_hash === args[1]);
          }
          return { c: rows.length };
        }
        return null;
      },
      all: async () => {
        if (s.startsWith('SELECT id, blob, created_at FROM collection_submissions')) {
          return {
            results: submissions
              .filter((sub) => sub.collection_id === args[0])
              .map((sub) => ({ id: sub.id, blob: sub.blob, created_at: sub.created_at })),
          };
        }
        if (s.startsWith('SELECT id FROM collections WHERE expires_at')) {
          const cutoff = args[0] as string;
          return {
            results: collections
              .filter((c) => Date.parse(c.expires_at) <= Date.parse(cutoff))
              .map((c) => ({ id: c.id })),
          };
        }
        return { results: [] };
      },
      run: async () => {
        if (s.startsWith('INSERT INTO collections')) {
          collections.push({
            id: args[0] as string,
            owner_user_id: (args[1] as string | null) ?? null,
            kind: args[2] as string,
            read_token_hash: args[3] as string,
            opens_at: (args[4] as string | null) ?? null,
            closes_at: (args[5] as string | null) ?? null,
            expires_at: args[6] as string,
            max_per_submitter: (args[7] as number | null) ?? null,
            max_total: (args[8] as number | null) ?? null,
            prompt: (args[9] as string | null) ?? null,
            fields: (args[10] as string | null) ?? null,
            reply_cta: (args[11] as string | null) ?? null,
            state: 'open',
            created_at: args[12] as string,
          });
        } else if (s.startsWith('INSERT INTO collection_submissions')) {
          submissions.push({
            id: args[0] as string,
            collection_id: args[1] as string,
            blob: args[2] as string,
            submitter_hash: (args[3] as string | null) ?? null,
            created_at: args[4] as string,
          });
        } else if (s.startsWith("UPDATE collections SET state = 'suspended'")) {
          const c = collections.find((c) => c.id === args[0]);
          if (c) c.state = 'suspended';
        } else if (s.startsWith("UPDATE collections SET state = 'expired'")) {
          const c = collections.find((c) => c.id === args[0]);
          if (c && (c.state === 'open' || c.state === 'closed')) c.state = 'expired';
        } else if (s.startsWith("UPDATE collections SET state = 'closed'")) {
          const c = collections.find((c) => c.id === args[0]);
          if (c && c.state === 'open') c.state = 'closed';
        } else if (s.startsWith("UPDATE collections SET state = 'open'")) {
          const c = collections.find((c) => c.id === args[0]);
          if (c && c.state === 'suspended') c.state = 'open';
        } else if (s.startsWith('DELETE FROM collection_submissions WHERE collection_id = ? AND id = ?')) {
          const idx = submissions.findIndex((sub) => sub.collection_id === args[0] && sub.id === args[1]);
          if (idx >= 0) submissions.splice(idx, 1);
        }
        return {};
      },
    };
  }

  const db = {
    prepare(sql: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) {
          bound = a;
          return stmt;
        },
        first: () => statement(sql, bound).first(),
        all: () => statement(sql, bound).all(),
        run: () => statement(sql, bound).run(),
      };
      return stmt;
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      // The batched purge statements use IN (?, ?, …). Re-run them as deletes.
      for (const _ of stmts) {
        // no-op: batch deletes handled below in the test that needs it
      }
      return [];
    },
  } as any;

  return { db, collections, submissions };
}

describe('collections — submit lifecycle', () => {
  it('create stores the token HASH, not the plaintext, and returns the token once', async () => {
    const store = fakeDb();
    const res = await createCollection({ db: store.db, ownerUserId: 'user_1', kind: 'rsvp', expiresAt: FAR_FUTURE });
    expect(res.readToken).toMatch(/^shpc_/);
    const row = store.collections[0];
    expect(row.read_token_hash).not.toContain(res.readToken);
    expect(row.read_token_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('persists prompt + fields (the structured-reply schema) when given', async () => {
    const store = fakeDb();
    const fields = JSON.stringify([{ id: 'name', label: 'Name', type: 'text', required: true }]);
    await createCollection({
      db: store.db,
      ownerUserId: 'u',
      kind: 'feedback',
      expiresAt: FAR_FUTURE,
      prompt: 'What did you think?',
      fields,
    });
    const row = store.collections[0];
    expect(row.prompt).toBe('What did you think?');
    expect(row.fields).toBe(fields);
  });

  it('stores null prompt + fields when omitted (back-compat default)', async () => {
    const store = fakeDb();
    await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const row = store.collections[0];
    expect(row.prompt).toBeNull();
    expect(row.fields).toBeNull();
  });

  it('persists a reply_cta label', async () => {
    const store = fakeDb();
    const created = await createCollection({ db: store.db, kind: 'feedback', expiresAt: null, replyCta: 'RSVP →' });
    expect(store.collections.find((c) => c.id === created.id)?.reply_cta).toBe('RSVP →');
  });

  it('submit succeeds in-window and returns a receipt', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE, maxPerSubmitter: 2 });
    const res = await submitToCollection({ db: store.db, id, blob: '{"name":"Ada"}', ipHash: 'ip-a' });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.receiptId).toMatch(/^csub-/);
    expect(store.submissions).toHaveLength(1);
  });

  it('rejects submissions when the window is closed (closes_at in the past)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({
      db: store.db,
      ownerUserId: 'u',
      kind: 'rsvp',
      closesAt: '2000-01-01T00:00:00.000Z',
      expiresAt: FAR_FUTURE,
    });
    const res = await submitToCollection({ db: store.db, id, blob: 'x', ipHash: 'ip-a' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(410);
      expect(res.error).toBe('window_closed');
    }
  });

  it('rejects submissions before the window opens (opens_at in the future)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({
      db: store.db,
      ownerUserId: 'u',
      kind: 'rsvp',
      opensAt: FAR_FUTURE,
      expiresAt: FAR_FUTURE,
    });
    const res = await submitToCollection({ db: store.db, id, blob: 'x', ipHash: 'ip-a' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('window_not_open');
  });

  it('enforces max_per_submitter (by submitter_hash)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE, maxPerSubmitter: 1 });
    const first = await submitToCollection({ db: store.db, id, blob: 'a', ipHash: 'ip-a' });
    expect(first.ok).toBe(true);
    const second = await submitToCollection({ db: store.db, id, blob: 'b', ipHash: 'ip-a' });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toBe('max_per_submitter');
    // A different submitter is still allowed.
    const other = await submitToCollection({ db: store.db, id, blob: 'c', ipHash: 'ip-b' });
    expect(other.ok).toBe(true);
  });

  it('enforces max_total across all submitters', async () => {
    const store = fakeDb();
    const { id } = await createCollection({
      db: store.db,
      ownerUserId: 'u',
      kind: 'rsvp',
      expiresAt: FAR_FUTURE,
      maxPerSubmitter: 10,
      maxTotal: 2,
    });
    expect((await submitToCollection({ db: store.db, id, blob: '1', ipHash: 'a' })).ok).toBe(true);
    expect((await submitToCollection({ db: store.db, id, blob: '2', ipHash: 'b' })).ok).toBe(true);
    const third = await submitToCollection({ db: store.db, id, blob: '3', ipHash: 'c' });
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.status).toBe(429);
      expect(third.error).toBe('collection_full');
    }
  });

  it('rejects an oversized blob (>64KB)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE, maxTotal: 100 });
    const big = 'x'.repeat(64 * 1024 + 1);
    const res = await submitToCollection({ db: store.db, id, blob: big, ipHash: 'ip-a' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(413);
      expect(res.error).toBe('blob_too_large');
    }
    // A blob exactly at the limit is accepted.
    const atLimit = await submitToCollection({ db: store.db, id, blob: 'y'.repeat(64 * 1024), ipHash: 'ip-b' });
    expect(atLimit.ok).toBe(true);
  });

  it('rejects a non-text blob', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const res = await submitToCollection({ db: store.db, id, blob: { not: 'text' } as unknown, ipHash: 'ip-a' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('invalid_blob');
  });

  it('404s submitting to a missing collection', async () => {
    const store = fakeDb();
    const res = await submitToCollection({ db: store.db, id: 'col-aaaaaaaaaaaa', blob: 'x', ipHash: 'ip' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(404);
  });
});

describe('collections — collector read', () => {
  it('read requires a credential (401 without token or owner)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const res = await readCollection({ db: store.db, id });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(401);
  });

  it('read with a WRONG token is forbidden (403)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const res = await readCollection({ db: store.db, id, readToken: 'shpc_wrong' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(403);
  });

  it('a submitter cannot read others — only the collector token returns submissions', async () => {
    const store = fakeDb();
    const { id, readToken } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE, maxPerSubmitter: 5 });
    await submitToCollection({ db: store.db, id, blob: 'secret-a', ipHash: 'ip-a' });
    await submitToCollection({ db: store.db, id, blob: 'secret-b', ipHash: 'ip-b' });

    // Submitter has no read token → 401.
    const asSubmitter = await readCollection({ db: store.db, id });
    expect(asSubmitter.ok).toBe(false);

    // Collector with the real token reads all.
    const asCollector = await readCollection({ db: store.db, id, readToken });
    expect(asCollector.ok).toBe(true);
    if (asCollector.ok) expect(asCollector.submissions.map((s) => s.blob).sort()).toEqual(['secret-a', 'secret-b']);
  });

  it('owner session reads without a token', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'owner-1', kind: 'rsvp', expiresAt: FAR_FUTURE });
    await submitToCollection({ db: store.db, id, blob: 'hi', ipHash: 'ip-a' });
    const res = await readCollection({ db: store.db, id, ownerUserId: 'owner-1' });
    expect(res.ok).toBe(true);
  });

  it('expired collection → 410 on read', async () => {
    const store = fakeDb();
    const { id } = await createCollection({
      db: store.db,
      ownerUserId: 'u',
      kind: 'rsvp',
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    const row = store.collections[0];
    const res = await readCollection({ db: store.db, id, ownerUserId: 'u' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(410);
    expect(row.state).toBe('expired');
  });
});

describe('collections — moderation + expiry', () => {
  it('suspend kills writes (451) and is owner/collector-agnostic', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const sus = await suspendCollection({ db: store.db, id });
    expect(sus.ok).toBe(true);
    const res = await submitToCollection({ db: store.db, id, blob: 'x', ipHash: 'ip-a' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(451);
  });

  it('purgeSubmission removes one submission (collector token)', async () => {
    const store = fakeDb();
    const { id, readToken } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE, maxPerSubmitter: 5 });
    const a = await submitToCollection({ db: store.db, id, blob: 'a', ipHash: 'ip-a' });
    await submitToCollection({ db: store.db, id, blob: 'b', ipHash: 'ip-b' });
    expect(store.submissions).toHaveLength(2);
    if (a.ok) {
      const del = await purgeSubmission({ db: store.db, id, submissionId: a.receiptId, readToken });
      expect(del.ok).toBe(true);
    }
    expect(store.submissions).toHaveLength(1);
  });

  it('purgeSubmission rejects a wrong token (403)', async () => {
    const store = fakeDb();
    const { id } = await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const res = await purgeSubmission({ db: store.db, id, submissionId: 'csub-x', readToken: 'shpc_nope' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(403);
  });

  it('purgeExpiredCollections reports collections past expiry', async () => {
    const store = fakeDb();
    await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: '2000-01-01T00:00:00.000Z' });
    await createCollection({ db: store.db, ownerUserId: 'u', kind: 'rsvp', expiresAt: FAR_FUTURE });
    const res = await purgeExpiredCollections({ db: store.db });
    expect(res.purged).toBe(1);
  });
});

/**
 * Dedicated aggregate fake for the admin oversight functions. Records every SQL
 * string so the content-boundary assertion can prove no blob is ever selected.
 */
function aggregateDb(
  collections: Array<{
    id: string;
    owner_user_id?: string | null;
    kind?: string;
    state?: string;
    expires_at?: string | null;
    created_at?: string | null;
    submission_count?: number;
  }>,
) {
  const rows = collections.map((c) => ({
    id: c.id,
    owner_user_id: c.owner_user_id ?? null,
    kind: c.kind ?? 'card',
    state: c.state ?? 'open',
    expires_at: c.expires_at ?? '2099-01-01T00:00:00Z',
    created_at: c.created_at ?? '2026-06-16T00:00:00Z',
    submission_count: c.submission_count ?? 0,
  }));
  const sqlLog: string[] = [];
  const db = {
    sqlLog,
    prepare(sql: string) {
      sqlLog.push(sql);
      const s = sql.replace(/\s+/g, ' ').trim();
      return {
        bind() {
          return this;
        },
        async first<T>(): Promise<T | null> {
          if (s.includes('COUNT(*) AS c FROM collection_submissions')) {
            return { c: rows.reduce((a, r) => a + r.submission_count, 0) } as T;
          }
          if (s.includes('SUM(CASE') && s.includes('FROM collections')) {
            return {
              total: rows.length,
              open: rows.filter((r) => r.state === 'open').length,
              closed: rows.filter((r) => r.state === 'closed').length,
              expired: rows.filter((r) => r.state === 'expired').length,
              suspended: rows.filter((r) => r.state === 'suspended').length,
              last_24h: 0,
            } as T;
          }
          return null;
        },
        async all<T>(): Promise<{ results: T[] }> {
          if (s.includes('LEFT JOIN collection_submissions') && s.includes('COUNT(s.id)')) {
            return {
              results: rows.map((r) => ({
                id: r.id,
                owner_user_id: r.owner_user_id,
                kind: r.kind,
                state: r.state,
                expires_at: r.expires_at,
                created_at: r.created_at,
                submission_count: r.submission_count,
              })) as T[],
            };
          }
          return { results: [] };
        },
        async run() {
          return {};
        },
      };
    },
  };
  return db;
}

describe('collections — admin oversight aggregates (metadata only)', () => {
  it('adminCollectionStats totals by state and sums submission COUNT', async () => {
    const db = aggregateDb([
      { id: 'col-a', state: 'open', submission_count: 3 },
      { id: 'col-b', state: 'suspended', submission_count: 1 },
      { id: 'col-c', state: 'expired', submission_count: 0 },
    ]);
    const stats = await adminCollectionStats({ db: db as never });
    expect(stats.total).toBe(3);
    expect(stats.open).toBe(1);
    expect(stats.suspended).toBe(1);
    expect(stats.expired).toBe(1);
    expect(stats.totalSubmissions).toBe(4);
  });

  it('adminListCollections returns submission COUNTs with owner/state metadata', async () => {
    const db = aggregateDb([
      { id: 'col-a', owner_user_id: 'u-1', kind: 'rsvp', state: 'open', submission_count: 9 },
    ]);
    const list = await adminListCollections({ db: db as never, limit: 50 });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'col-a',
      ownerUserId: 'u-1',
      kind: 'rsvp',
      state: 'open',
      submissionCount: 9,
    });
  });

  it('NEVER selects the submission blob — every collection_submissions query is a COUNT', async () => {
    const db = aggregateDb([{ id: 'col-a', submission_count: 2 }]);
    await adminCollectionStats({ db: db as never });
    await adminListCollections({ db: db as never });
    const subQueries = db.sqlLog.filter((s) => s.includes('collection_submissions'));
    expect(subQueries.length).toBeGreaterThan(0);
    for (const sql of subQueries) {
      expect(sql).not.toMatch(/SELECT[\s\S]*\bblob\b/i);
      expect(sql.toLowerCase()).toContain('count(');
    }
  });
});
