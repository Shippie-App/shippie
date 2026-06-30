/**
 * Unit tests for the shared moderation action logic. The deep leaf modules
 * (audit log, maker notify, KV kill-switch, drop/collection services) are
 * mocked at the boundary so we can assert each entity's orchestration:
 *   - the right mutation runs,
 *   - an audit row is emitted with the right shape,
 *   - report rows are actioned/resolved,
 *   - the KV kill-switch fires for app suspends and fails loud without CACHE.
 *
 * Drizzle SQL itself is not under test (integration covers that) — this pins
 * the helper contract that /admin/moderation and /admin/drops both depend on.
 */
import { describe, expect, it, vi } from 'vitest';

const audits: Array<Record<string, unknown>> = [];
const notifications: Array<Record<string, unknown>> = [];
const suspendedKv: string[] = [];
const busted: string[] = [];
const suspendedDrops: Array<{ id: string; reason: string }> = [];
const suspendedCollections: Array<{ id: string; reason: string }> = [];

vi.mock('$server/admin/audit', () => ({
  recordAudit: (_db: unknown, row: Record<string, unknown>) => {
    audits.push(row);
    return Promise.resolve();
  },
}));
vi.mock('$server/admin/notify-maker', () => ({
  notifyMakerOfTakedown: (_env: unknown, _db: unknown, input: Record<string, unknown>) => {
    notifications.push(input);
    return Promise.resolve();
  },
}));
vi.mock('$server/deploy/kv-write', () => ({
  writeSuspension: (_kv: unknown, slug: string) => {
    suspendedKv.push(slug);
    return Promise.resolve();
  },
}));
vi.mock('$server/wrapper/platform-client', () => ({
  bustSuspensionCache: (slug: string) => {
    busted.push(slug);
  },
}));
vi.mock('$server/drops/service', () => ({
  suspendDrop: ({ id, reason }: { id: string; reason: string }) => {
    if (!id) return Promise.resolve({ ok: false, status: 400, error: 'missing drop id' });
    suspendedDrops.push({ id, reason });
    return Promise.resolve({ ok: true, status: 200 });
  },
}));
vi.mock('$server/collections/service', () => ({
  suspendCollection: ({ id, reason }: { id: string; reason: string }) => {
    suspendedCollections.push({ id, reason });
    return Promise.resolve({ ok: true, status: 200 });
  },
}));

// Distinct table markers so the drizzle fake can route .from() to the right
// seed without relying on selected-column shapes.
vi.mock('$server/db/client', () => ({
  schema: {
    feedbackItems: { __table: 'feedback' },
    appReports: { __table: 'appReports' },
    apps: { __table: 'apps' },
    users: { __table: 'users' },
  },
}));

const {
  setFeedbackStatus,
  setAppReportStatus,
  suspendAppFromReport,
  suspendDropFromReport,
  deleteDropFromReport,
} = await import('./moderation-actions');

const admin = { id: 'admin-1', email: 'a@b.c', username: 'a', displayName: null, isAdmin: true as const };

// ── Drizzle fake: returns seeded rows, records updates. ──────────────────────
function fakeDrizzle(seed: { feedback?: Array<{ id: string; status: string }>; report?: { id: string; appId: string; slug: string; status: string }; app?: { id: string; slug: string; makerId: string } }) {
  const feedback = new Map((seed.feedback ?? []).map((f) => [f.id, { ...f }]));
  const reportRow = seed.report ? { ...seed.report } : null;
  const appRow = seed.app ? { ...seed.app } : null;
  return {
    select() {
      let kind: 'feedback' | 'appReports' | 'apps' | 'users' = 'feedback';
      const chain = {
        from(tbl?: { __table?: string }) {
          if (tbl?.__table) kind = tbl.__table as typeof kind;
          return chain;
        },
        innerJoin() { return chain; },
        leftJoin() { return chain; },
        where() { return chain; },
        orderBy() { return chain; },
        limit() {
          if (kind === 'appReports') return Promise.resolve(reportRow ? [reportRow] : []);
          if (kind === 'apps') return Promise.resolve(appRow ? [appRow] : []);
          return Promise.resolve([...feedback.values()]);
        },
      };
      return chain;
    },
    update() {
      return {
        set() {
          return { where: () => Promise.resolve() };
        },
      };
    },
  };
}

function fakeD1() {
  const runs: string[] = [];
  const deletes: string[] = [];
  return {
    runs,
    deletes,
    prepare(sql: string) {
      const stmt = {
        bind() { return stmt; },
        run() { runs.push(sql); return Promise.resolve({ success: true }); },
        first() { return Promise.resolve({ collection_id: null }); },
      };
      return stmt;
    },
    delete(k: string) { deletes.push(k); return Promise.resolve(); },
  };
}

function reset() {
  audits.length = 0;
  notifications.length = 0;
  suspendedKv.length = 0;
  busted.length = 0;
  suspendedDrops.length = 0;
  suspendedCollections.length = 0;
}

describe('setFeedbackStatus', () => {
  it('updates and audits a valid status change', async () => {
    reset();
    const db = fakeDrizzle({ feedback: [{ id: 'fb-1', status: 'open' }] });
    const res = await setFeedbackStatus(db as never, admin, 'fb-1', 'hidden');
    expect(res).toMatchObject({ ok: true });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'feedback.moderate', targetTable: 'feedback_items', targetId: 'fb-1' });
  });

  it('rejects an invalid status with 400', async () => {
    reset();
    const db = fakeDrizzle({ feedback: [{ id: 'fb-1', status: 'open' }] });
    const res = await setFeedbackStatus(db as never, admin, 'fb-1', 'bogus');
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(audits).toHaveLength(0);
  });

  it('404s a missing feedback id', async () => {
    reset();
    const db = fakeDrizzle({ feedback: [] });
    const res = await setFeedbackStatus(db as never, admin, 'nope', 'hidden');
    expect(res).toMatchObject({ ok: false, status: 404 });
  });
});

describe('setAppReportStatus', () => {
  it('updates and audits a status change', async () => {
    reset();
    const db = fakeDrizzle({ report: { id: 'r-1', appId: 'app-1', slug: 's', status: 'open' } });
    const res = await setAppReportStatus(db as never, admin, 'r-1', 'reviewing');
    expect(res).toMatchObject({ ok: true });
    expect(audits[0]).toMatchObject({ action: 'admin.report.set_status', targetTable: 'app_reports' });
  });

  it('no-ops when status is unchanged', async () => {
    reset();
    const db = fakeDrizzle({ report: { id: 'r-1', appId: 'app-1', slug: 's', status: 'open' } });
    const res = await setAppReportStatus(db as never, admin, 'r-1', 'open');
    expect(res).toMatchObject({ ok: true, noop: true });
    expect(audits).toHaveLength(0);
  });
});

describe('suspendAppFromReport', () => {
  it('fires the KV kill-switch, audits, and notifies the maker', async () => {
    reset();
    const db = fakeDrizzle({
      report: { id: 'r-1', appId: 'app-1', slug: 'evil-app', status: 'open' },
      app: { id: 'app-1', slug: 'evil-app', makerId: 'maker-1' },
    });
    const d1 = fakeD1();
    const res = await suspendAppFromReport({ DB: d1 as never, CACHE: {} as never }, db as never, admin, 'r-1');
    expect(res).toMatchObject({ ok: true });
    expect(suspendedKv).toContain('evil-app');
    expect(busted).toContain('evil-app');
    expect(notifications[0]).toMatchObject({ slug: 'evil-app', makerId: 'maker-1' });
    expect(audits.some((a) => a.action === 'admin.report.suspend')).toBe(true);
    // slug reserved via raw D1 INSERT.
    expect(d1.runs.some((s) => s.includes('reserved_slugs'))).toBe(true);
  });

  it('fails loud (503) when the enforcement cache is unavailable', async () => {
    reset();
    const db = fakeDrizzle({
      report: { id: 'r-1', appId: 'app-1', slug: 'evil-app', status: 'open' },
      app: { id: 'app-1', slug: 'evil-app', makerId: 'maker-1' },
    });
    const d1 = fakeD1();
    const res = await suspendAppFromReport({ DB: d1 as never, CACHE: undefined }, db as never, admin, 'r-1');
    expect(res).toMatchObject({ ok: false, status: 503 });
    expect(suspendedKv).toHaveLength(0);
  });
});

describe('suspendDropFromReport', () => {
  it('suspends via the service and actions open reports', async () => {
    reset();
    const d1 = fakeD1();
    const res = await suspendDropFromReport({ DB: d1 as never, CACHE: {} as never }, 'drp-1', 'report:phishing');
    expect(res).toMatchObject({ ok: true });
    expect(suspendedDrops).toContainEqual({ id: 'drp-1', reason: 'report:phishing' });
    expect(d1.runs.some((s) => s.includes("UPDATE drop_reports SET status = 'actioned'"))).toBe(true);
  });

  it('rejects a missing drop id', async () => {
    reset();
    const d1 = fakeD1();
    const res = await suspendDropFromReport({ DB: d1 as never, CACHE: {} as never }, '', 'policy');
    expect(res).toMatchObject({ ok: false, status: 400 });
  });
});

describe('deleteDropFromReport', () => {
  it('marks the drop deleted, purges KV state, and resolves reports', async () => {
    reset();
    const d1 = fakeD1();
    const res = await deleteDropFromReport({ DB: d1 as never, CACHE: d1 as never }, 'drp-1');
    expect(res).toMatchObject({ ok: true });
    expect(d1.runs.some((s) => s.includes("UPDATE drops SET state = 'deleted'"))).toBe(true);
    expect(d1.runs.some((s) => s.includes("UPDATE drop_reports SET status = 'resolved'"))).toBe(true);
    expect(d1.deletes).toContain('drops:drp-1:state');
  });
});
