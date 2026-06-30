/**
 * /admin/safety/+page.server tests.
 *
 * Pins the contract: the auth gate runs first (redirect unauth, 404 non-admin,
 * mirroring the other admin pages), and on success the load returns the
 * { summary, signals } shape from the aggregate module. The aggregate's own SQL
 * is covered by aggregate.test.ts — here we mock it at the module boundary.
 */
import { describe, expect, it, vi } from 'vitest';

const summaryStub = {
  openDropReports: 1,
  openAppReports: 2,
  openFeedback: 3,
  scanBlockedDrops: 4,
  suspendedDrops: 5,
  suspendedApps: 6,
  archivedApps: 7,
  cspViolations24h: 8,
  cspViolations7d: 9,
};
const signalsStub = [
  { type: 'csp_violation', refId: 'csp-1', subjectId: 'drp-aaaaaaaaaaaa', reason: 'connect-src', when: '2026-06-17T12:00:00Z' },
];

vi.mock('$server/safety/aggregate', () => ({
  safetySummary: vi.fn(async () => summaryStub),
  recentSignals: vi.fn(async () => signalsStub),
}));

const { load } = await import('./+page.server');

const NO_PLATFORM = Symbol('no-platform');

function makeEvent(overrides: {
  user?: { id: string; email: string; isAdmin: boolean; username?: string | null; displayName?: string | null } | null;
  platform?: { env: { DB?: unknown } } | typeof NO_PLATFORM;
}) {
  const url = new URL('https://shippie.app/admin/safety');
  return {
    locals: {
      user:
        overrides.user === undefined
          ? { id: 'admin-1', email: 'a@b.c', username: 'a', displayName: null, avatarUrl: null, isAdmin: true }
          : overrides.user,
      session: null,
      lucia: null,
    },
    url,
    request: new Request('https://shippie.app/admin/safety'),
    platform:
      overrides.platform === NO_PLATFORM
        ? undefined
        : overrides.platform === undefined
          ? { env: { DB: {} } }
          : overrides.platform,
    cookies: { get: () => undefined, set: () => undefined } as unknown,
    fetch: globalThis.fetch,
    params: {},
    setHeaders: () => undefined,
    isDataRequest: false,
    isSubRequest: false,
    route: { id: '/admin/safety' },
  };
}

describe('admin /safety load — auth gate', () => {
  it('redirects unauthenticated visitors to /auth/login', async () => {
    let thrown: { status?: number; location?: string } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await load(makeEvent({ user: null }) as any);
    } catch (e) {
      thrown = e as { status?: number; location?: string };
    }
    expect(thrown?.status).toBe(303);
    expect(thrown?.location).toContain('/auth/login');
  });

  it('404s signed-in non-admins', async () => {
    let thrown: { status?: number } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await load(makeEvent({ user: { id: 'u1', email: 'u@x.y', username: 'u', displayName: null, isAdmin: false } }) as any);
    } catch (e) {
      thrown = e as { status?: number };
    }
    expect(thrown?.status).toBe(404);
  });
});

describe('admin /safety load — shape', () => {
  it('returns summary + signals for an admin with DB', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = (await load(makeEvent({}) as any)) as { summary: typeof summaryStub; signals: typeof signalsStub };
    expect(result.summary).toEqual(summaryStub);
    expect(result.signals).toEqual(signalsStub);
  });

  it('returns empty payload + unavailable when no DB binding', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = (await load(makeEvent({ platform: NO_PLATFORM }) as any)) as {
      summary: { openDropReports: number };
      signals: unknown[];
      unavailable?: string;
    };
    expect(result.signals).toEqual([]);
    expect(result.summary.openDropReports).toBe(0);
    expect(result.unavailable).toBe('database unavailable');
  });
});
