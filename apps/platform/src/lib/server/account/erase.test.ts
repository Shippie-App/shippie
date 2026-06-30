import { describe, it, expect } from 'vitest';
import type { D1Database, R2Bucket, KVNamespace } from '@cloudflare/workers-types';
import { eraseAccount } from './erase';

/**
 * A small stateful in-memory fake for D1 + R2 + KV.
 *
 * The platform tests don't have a real SQLite harness (no better-sqlite3 /
 * miniflare in deps), and a per-SQL canned-response fake can't prove "rows
 * gone / rows untouched" across a multi-table sweep. So this fake actually
 * stores rows in Maps and implements the narrow SQL grammar the erase service
 * issues: SELECT ... WHERE col = ?, DELETE FROM t WHERE col = ?, and
 * DELETE FROM t WHERE col IN (...). That lets us assert the real post-state.
 */

type Row = Record<string, unknown>;

class FakeD1 {
  tables = new Map<string, Row[]>();

  seed(table: string, rows: Row[]) {
    this.tables.set(table, [...(this.tables.get(table) ?? []), ...rows.map((r) => ({ ...r }))]);
  }

  rows(table: string): Row[] {
    return this.tables.get(table) ?? [];
  }

  private static parseTable(sql: string): string | null {
    const m = /\bFROM\s+([a-z_][a-z0-9_]*)/i.exec(sql) ?? /\bINTO\s+([a-z_][a-z0-9_]*)/i.exec(sql)
      ?? /\bUPDATE\s+([a-z_][a-z0-9_]*)/i.exec(sql) ?? /DELETE\s+FROM\s+([a-z_][a-z0-9_]*)/i.exec(sql);
    return m?.[1] ?? null;
  }

  /** col = ? or col IN (?,?,...) or col1 = ? AND col2 = 'literal' — returns a predicate over rows given binds. */
  private static matcher(sql: string, binds: unknown[]): (row: Row) => boolean {
    const inMatch = /WHERE\s+([a-z_][a-z0-9_]*)\s+IN\s*\(([^)]*)\)/i.exec(sql);
    if (inMatch) {
      const col = inMatch[1];
      const values = new Set(binds.map(String));
      return (row) => values.has(String(row[col]));
    }
    // Two-condition AND: col1 = ? AND col2 = 'literal' (used by store_account_credentials)
    const andMatch = /WHERE\s+([a-z_][a-z0-9_]*)\s*=\s*\?\s+AND\s+([a-z_][a-z0-9_]*)\s*=\s*'([^']*)'/i.exec(sql);
    if (andMatch) {
      const col1 = andMatch[1];
      const col2 = andMatch[2];
      const literal = andMatch[3];
      const wanted = String(binds[0]);
      return (row) => String(row[col1]) === wanted && String(row[col2]) === literal;
    }
    const eqMatch = /WHERE\s+([a-z_][a-z0-9_]*)\s*=\s*\?/i.exec(sql);
    if (eqMatch) {
      const col = eqMatch[1];
      const wanted = String(binds[0]);
      return (row) => String(row[col]) === wanted;
    }
    return () => true;
  }

  prepare(sql: string) {
    const db = this;
    const run = (binds: unknown[]) => {
      const table = FakeD1.parseTable(sql);
      if (!table) return { results: [], success: true };
      if (/^\s*DELETE/i.test(sql)) {
        const match = FakeD1.matcher(sql, binds);
        const kept = db.rows(table).filter((r) => !match(r));
        db.tables.set(table, kept);
        return { results: [], success: true };
      }
      if (/^\s*UPDATE/i.test(sql)) {
        // Support UPDATE <table> SET <col> = NULL WHERE <col> = ? — used by
        // the cross-entity anonymization step in eraseAccount.
        const setMatch = /SET\s+([a-z_][a-z0-9_]*)\s*=\s*NULL/i.exec(sql);
        const whereMatch = /WHERE\s+([a-z_][a-z0-9_]*)\s*=\s*\?/i.exec(sql);
        if (setMatch && whereMatch && table) {
          const setCol = setMatch[1];
          const whereCol = whereMatch[1];
          const wanted = String(binds[0]);
          for (const row of db.rows(table)) {
            if (String(row[whereCol]) === wanted) {
              row[setCol] = null;
            }
          }
        }
        return { results: [], success: true };
      }
      return { results: [], success: true };
    };
    return {
      bind(...binds: unknown[]) {
        return {
          async run() {
            return run(binds);
          },
          async first<T = Row>() {
            const table = FakeD1.parseTable(sql);
            if (!table) return null;
            const match = FakeD1.matcher(sql, binds);
            const hit = db.rows(table).find(match);
            // Project: if the SELECT lists explicit columns, return the row as-is
            // (callers select specific columns; our rows already hold them).
            return (hit ?? null) as T | null;
          },
          async all<T = Row>() {
            const table = FakeD1.parseTable(sql);
            if (!table) return { results: [] as T[] };
            const match = FakeD1.matcher(sql, binds);
            return { results: db.rows(table).filter(match) as T[] };
          },
        };
      },
    };
  }

  async batch(statements: Array<{ run: () => Promise<unknown> }>) {
    const out = [];
    for (const s of statements) out.push(await s.run());
    return out;
  }
}

class FakeR2 {
  store = new Set<string>();
  constructor(initial: string[] = []) {
    for (const k of initial) this.store.add(k);
  }
  async list({ prefix, cursor }: { prefix: string; cursor?: string }) {
    void cursor;
    return {
      objects: [...this.store].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
      cursor: undefined as string | undefined,
    };
  }
  async delete(keys: string | string[]) {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.store.delete(k);
  }
}

class FakeKV {
  store = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) this.store.set(k, v);
  }
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.store.set(key, value);
  }
  async delete(key: string) {
    this.store.delete(key);
  }
}

function seedUserWorld(db: FakeD1, userId: string, slug: string, dropId: string, colId: string) {
  db.seed('users', [{ id: userId, email: `${userId}@example.com`, username: userId }]);
  db.seed('sessions', [{ id: `sess-${userId}`, user_id: userId }]);
  db.seed('apps', [{ id: `app-${userId}`, slug, maker_id: userId }]);
  db.seed('deploys', [{ id: `dep-${userId}`, app_id: `app-${userId}` }]);
  db.seed('app_data', [{ id: `ad-${userId}`, app_id: `app-${userId}`, user_id: userId }]);
  db.seed('app_ratings', [{ app_id: 'other-app', user_id: userId, rating: 5 }]);
  db.seed('push_subscriptions', [{ id: `ps-${userId}`, user_id: userId, app_id: `app-${userId}` }]);
  db.seed('user_dock', [{ user_id: userId, app_slug: slug }]);
  db.seed('drops', [
    { id: dropId, owner_user_id: userId, collection_id: colId, state: 'live' },
  ]);
  db.seed('drop_versions', [
    { id: `${dropId}_v1`, drop_id: dropId, storage_prefix: `drops/${dropId}/v1` },
  ]);
  db.seed('drop_reports', [{ id: `rep-${dropId}`, drop_id: dropId, status: 'open' }]);
  db.seed('collections', [{ id: colId, owner_user_id: userId, state: 'open' }]);
  db.seed('collection_submissions', [{ id: `csub-${colId}`, collection_id: colId, blob: 'x' }]);
}

describe('eraseAccount', () => {
  it('removes ALL of a user\'s apps, drops, collections, submissions, files (D1+R2+KV) and returns counts', async () => {
    const db = new FakeD1();
    const slug = 'alice-app';
    const dropId = 'drp-aaaaaaaaaaaa';
    const colId = 'col-aaaaaaaaaaaa';
    seedUserWorld(db, 'alice', slug, dropId, colId);

    const r2 = new FakeR2([
      `apps/${slug}/v1/index.html`,
      `apps/${slug}/v2/app.js`,
      `drops/${dropId}/v1/index.html`,
      `drops/${dropId}/v1/style.css`,
    ]);
    const kv = new FakeKV({
      [`apps:${slug}:meta`]: '{}',
      [`apps:${slug}:active`]: '2',
      [`apps:${slug}:suspended`]: 'x',
      [`drops:${dropId}:state`]: '{}',
    });

    const counts = await eraseAccount(
      { db: db as unknown as D1Database, r2: r2 as unknown as R2Bucket, kv: kv as unknown as KVNamespace },
      'alice',
    );

    // Counts
    expect(counts.apps).toBe(1);
    expect(counts.drops).toBe(1);
    expect(counts.collections).toBe(1);
    expect(counts.files).toBeGreaterThanOrEqual(4); // 2 app objects + 2 drop objects

    // D1 rows gone
    expect(db.rows('users')).toHaveLength(0);
    expect(db.rows('sessions')).toHaveLength(0);
    expect(db.rows('apps')).toHaveLength(0);
    expect(db.rows('deploys')).toHaveLength(0);
    expect(db.rows('app_data')).toHaveLength(0);
    expect(db.rows('app_ratings')).toHaveLength(0);
    expect(db.rows('push_subscriptions')).toHaveLength(0);
    expect(db.rows('user_dock')).toHaveLength(0);
    expect(db.rows('drops')).toHaveLength(0);
    expect(db.rows('drop_versions')).toHaveLength(0);
    expect(db.rows('drop_reports')).toHaveLength(0);
    expect(db.rows('collections')).toHaveLength(0);
    expect(db.rows('collection_submissions')).toHaveLength(0);

    // R2 purged (both app + drop prefixes)
    expect([...r2.store]).toHaveLength(0);

    // KV purged
    expect([...kv.store.keys()]).toHaveLength(0);
  });

  it('anonymizes cross-entity reference columns (set-null) without deleting those rows', async () => {
    const db = new FakeD1();

    // User A (alice) — the one being erased.
    db.seed('users', [{ id: 'alice', email: 'alice@example.com', username: 'alice' }]);
    // User B (bob) — owns the app; his rows must survive untouched.
    db.seed('users', [{ id: 'bob', email: 'bob@example.com', username: 'bob' }]);
    db.seed('apps', [{ id: 'app-bob', slug: 'bob-app', maker_id: 'bob' }]);

    // Cross-entity rows: belong to bob's app, but REFERENCE alice.
    db.seed('analytics_events', [
      { id: 'ae-1', app_id: 'app-bob', user_id: 'alice', event_name: 'click' },
    ]);
    db.seed('app_reports', [
      { id: 'rep-1', app_id: 'app-bob', slug: 'bob-app', reporter_user_id: 'alice', reason: 'spam', status: 'open', reviewed_by: null },
      { id: 'rep-2', app_id: 'app-bob', slug: 'bob-app', reporter_user_id: null, reason: 'dmca', status: 'reviewing', reviewed_by: 'alice' },
    ]);
    db.seed('feedback_items', [
      { id: 'fi-1', app_id: 'app-bob', user_id: 'alice', type: 'bug', status: 'open' },
    ]);
    // Bob's own feedback — must remain fully intact.
    db.seed('feedback_items', [
      { id: 'fi-bob', app_id: 'app-bob', user_id: 'bob', type: 'feature', status: 'open' },
    ]);

    await eraseAccount({ db: db as unknown as D1Database }, 'alice');

    // Cross-entity rows STILL EXIST (were not deleted).
    expect(db.rows('analytics_events')).toHaveLength(1);
    expect(db.rows('app_reports')).toHaveLength(2);
    expect(db.rows('feedback_items')).toHaveLength(2);

    // But alice's user_id references are now NULL.
    const ae = db.rows('analytics_events')[0];
    expect(ae.user_id).toBeNull();

    const rep1 = db.rows('app_reports').find((r) => r.id === 'rep-1')!;
    expect(rep1.reporter_user_id).toBeNull();

    const rep2 = db.rows('app_reports').find((r) => r.id === 'rep-2')!;
    expect(rep2.reviewed_by).toBeNull();

    const fi = db.rows('feedback_items').find((r) => r.id === 'fi-1')!;
    expect(fi.user_id).toBeNull();

    // Bob's own feedback row is untouched.
    const fiBob = db.rows('feedback_items').find((r) => r.id === 'fi-bob')!;
    expect(fiBob.user_id).toBe('bob');

    // Alice's user row is gone.
    expect(db.rows('users').map((r) => r.id)).toEqual(['bob']);
  });

  it('erases ios_verify_kits and store_account_credentials (real table names, not phantom ones)', async () => {
    const db = new FakeD1();
    const appId = 'app-alice';

    db.seed('users', [{ id: 'alice', email: 'alice@example.com', username: 'alice' }]);
    db.seed('apps', [{ id: appId, slug: 'alice-app', maker_id: 'alice' }]);

    // ios_verify_kits: one scoped to alice's app (swept by app sweep), one issued_to alice
    // on a different app (swept by the issued_to sweep)
    db.seed('ios_verify_kits', [
      { id: 'ivk-1', app_id: appId, signing_config_id: 'sc-1', nonce: 'n1', secret: 's1', kit_version: 1, issued_to: 'alice', issued_at: '2024-01-01', expires_at: '2024-12-31' },
      { id: 'ivk-cross', app_id: 'app-other', signing_config_id: 'sc-2', nonce: 'n2', secret: 's2', kit_version: 1, issued_to: 'alice', issued_at: '2024-01-01', expires_at: '2024-12-31' },
    ]);

    // store_account_credentials: user-scoped and app-scoped
    db.seed('store_account_credentials', [
      { id: 'sac-user', subject_type: 'user', subject_id: 'alice', platform: 'ios', credential_type: 'api_key', label: 'main', encrypted_value: 'enc1' },
      { id: 'sac-app', subject_type: 'app', subject_id: appId, platform: 'ios', credential_type: 'cert', label: 'main', encrypted_value: 'enc2' },
    ]);

    // A second user's credential that must survive
    db.seed('store_account_credentials', [
      { id: 'sac-bob', subject_type: 'user', subject_id: 'bob', platform: 'ios', credential_type: 'api_key', label: 'main', encrypted_value: 'enc3' },
    ]);

    await eraseAccount({ db: db as unknown as D1Database }, 'alice');

    // Alice's kits gone (both app-scoped via app sweep + cross-app via issued_to sweep)
    expect(db.rows('ios_verify_kits').map((r) => r.id)).not.toContain('ivk-1');
    expect(db.rows('ios_verify_kits').map((r) => r.id)).not.toContain('ivk-cross');

    // Alice's credentials gone (user-scoped + app-scoped)
    expect(db.rows('store_account_credentials').map((r) => r.id)).not.toContain('sac-user');
    expect(db.rows('store_account_credentials').map((r) => r.id)).not.toContain('sac-app');

    // Bob's credential survives
    expect(db.rows('store_account_credentials').map((r) => r.id)).toContain('sac-bob');
  });

  it('erases owned venues (with child rows) and spaces (with child rows)', async () => {
    const db = new FakeD1();

    db.seed('users', [
      { id: 'alice', email: 'alice@example.com', username: 'alice' },
      { id: 'bob', email: 'bob@example.com', username: 'bob' },
    ]);

    // Alice owns a venue with child venue_hubs and venue_sessions
    db.seed('venues', [
      { id: 'venue-alice', slug: 'alice-fest', name: 'Alice Fest', organiser_user_id: 'alice', status: 'live' },
      { id: 'venue-bob', slug: 'bob-fest', name: 'Bob Fest', organiser_user_id: 'bob', status: 'live' },
    ]);
    db.seed('venue_hubs', [
      { venue_id: 'venue-alice', hub_id: 'hub-1', url: 'https://hub1.example.com', priority_rank: 1 },
      { venue_id: 'venue-bob', hub_id: 'hub-2', url: 'https://hub2.example.com', priority_rank: 1 },
    ]);
    db.seed('venue_sessions', [
      { id: 'vs-alice', venue_id: 'venue-alice', name: 'Quiz Night', starts_at: '2024-06-01', status: 'scheduled' },
      { id: 'vs-bob', venue_id: 'venue-bob', name: 'Game Night', starts_at: '2024-06-02', status: 'scheduled' },
    ]);

    // Alice owns a space with child rows
    db.seed('spaces', [
      { id: 'space-alice', name: 'Alice Space', created_by: 'alice', status: 'active' },
      { id: 'space-bob', name: 'Bob Space', created_by: 'bob', status: 'active' },
    ]);
    db.seed('space_join_tokens', [
      { id: 'sjt-alice', space_id: 'space-alice', app_id: 'app-a', invite_id: 'inv-1', role: 'viewer', claim_count: 0, created_by: 'alice' },
      { id: 'sjt-bob', space_id: 'space-bob', app_id: 'app-b', invite_id: 'inv-2', role: 'viewer', claim_count: 0, created_by: 'bob' },
    ]);
    db.seed('space_apps', [
      { id: 'sa-alice', space_id: 'space-alice', app_id: 'app-a', app_slug: 'app-a' },
      { id: 'sa-bob', space_id: 'space-bob', app_id: 'app-b', app_slug: 'app-b' },
    ]);
    db.seed('space_audit_log', [
      { id: 'sal-alice', space_id: 'space-alice', action: 'created', actor_id: 'alice' },
      { id: 'sal-bob', space_id: 'space-bob', action: 'created', actor_id: 'bob' },
    ]);

    await eraseAccount({ db: db as unknown as D1Database }, 'alice');

    // Alice's venue and its children are gone
    expect(db.rows('venues').map((r) => r.id)).not.toContain('venue-alice');
    expect(db.rows('venue_hubs').map((r) => r.venue_id)).not.toContain('venue-alice');
    expect(db.rows('venue_sessions').map((r) => r.venue_id)).not.toContain('venue-alice');

    // Bob's venue and its children survive
    expect(db.rows('venues').map((r) => r.id)).toContain('venue-bob');
    expect(db.rows('venue_hubs').map((r) => r.venue_id)).toContain('venue-bob');
    expect(db.rows('venue_sessions').map((r) => r.venue_id)).toContain('venue-bob');

    // Alice's space and its children are gone
    expect(db.rows('spaces').map((r) => r.id)).not.toContain('space-alice');
    expect(db.rows('space_join_tokens').map((r) => r.space_id)).not.toContain('space-alice');
    expect(db.rows('space_apps').map((r) => r.space_id)).not.toContain('space-alice');
    // space_audit_log for alice's space is deleted (owned rows); cross-entity actor_id nulled separately
    expect(db.rows('space_audit_log').map((r) => r.space_id)).not.toContain('space-alice');

    // Bob's space and its children survive
    expect(db.rows('spaces').map((r) => r.id)).toContain('space-bob');
    expect(db.rows('space_join_tokens').map((r) => r.space_id)).toContain('space-bob');
    expect(db.rows('space_apps').map((r) => r.space_id)).toContain('space-bob');
    expect(db.rows('space_audit_log').map((r) => r.space_id)).toContain('space-bob');

    // Alice's user row is gone; Bob's survives
    expect(db.rows('users').map((r) => r.id)).toEqual(['bob']);
  });

  it('NEVER touches a second user\'s data', async () => {
    const db = new FakeD1();
    seedUserWorld(db, 'alice', 'alice-app', 'drp-aaaaaaaaaaaa', 'col-aaaaaaaaaaaa');
    seedUserWorld(db, 'bob', 'bob-app', 'drp-bbbbbbbbbbbb', 'col-bbbbbbbbbbbb');

    const r2 = new FakeR2([
      'apps/alice-app/v1/index.html',
      'apps/bob-app/v1/index.html',
      'drops/drp-aaaaaaaaaaaa/v1/index.html',
      'drops/drp-bbbbbbbbbbbb/v1/index.html',
    ]);
    const kv = new FakeKV({
      'apps:alice-app:meta': '{}',
      'apps:bob-app:meta': '{}',
      'drops:drp-aaaaaaaaaaaa:state': '{}',
      'drops:drp-bbbbbbbbbbbb:state': '{}',
    });

    await eraseAccount(
      { db: db as unknown as D1Database, r2: r2 as unknown as R2Bucket, kv: kv as unknown as KVNamespace },
      'alice',
    );

    // Bob is fully intact.
    expect(db.rows('users').map((r) => r.id)).toEqual(['bob']);
    expect(db.rows('sessions').map((r) => r.user_id)).toEqual(['bob']);
    expect(db.rows('apps').map((r) => r.maker_id)).toEqual(['bob']);
    expect(db.rows('deploys')).toHaveLength(1);
    expect(db.rows('app_data').map((r) => r.user_id)).toEqual(['bob']);
    expect(db.rows('app_ratings').map((r) => r.user_id)).toEqual(['bob']);
    expect(db.rows('push_subscriptions').map((r) => r.user_id)).toEqual(['bob']);
    expect(db.rows('user_dock').map((r) => r.user_id)).toEqual(['bob']);
    expect(db.rows('drops').map((r) => r.owner_user_id)).toEqual(['bob']);
    expect(db.rows('drop_versions').map((r) => r.drop_id)).toEqual(['drp-bbbbbbbbbbbb']);
    expect(db.rows('drop_reports').map((r) => r.drop_id)).toEqual(['drp-bbbbbbbbbbbb']);
    expect(db.rows('collections').map((r) => r.owner_user_id)).toEqual(['bob']);
    expect(db.rows('collection_submissions').map((r) => r.collection_id)).toEqual(['col-bbbbbbbbbbbb']);

    // Bob's R2 + KV survive; Alice's are gone.
    expect([...r2.store].sort()).toEqual([
      'apps/bob-app/v1/index.html',
      'drops/drp-bbbbbbbbbbbb/v1/index.html',
    ]);
    expect([...kv.store.keys()].sort()).toEqual([
      'apps:bob-app:meta',
      'drops:drp-bbbbbbbbbbbb:state',
    ]);
  });
});
