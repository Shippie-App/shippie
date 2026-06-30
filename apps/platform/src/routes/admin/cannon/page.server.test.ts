/**
 * /admin/cannon/+page.server tests.
 *
 * Pins the moderation contract:
 *   - The auth gate (requireAdmin) runs first on every action — non-admins are
 *     404'd (the admin surface is masked, mirroring admin/drops + admin root).
 *   - `verify` flips a pending row to status='verified' via the D1 binding.
 *   - `reject` flips a pending row to status='rejected'.
 *   - `publish-editorial` appends a url-bearing editorial card to the cannon
 *     news feed and never stamps `verified`.
 *
 * We mock the feeds store at the module boundary so publish-editorial runs its
 * full path against an in-memory fake rather than real D1.
 */
import { describe, expect, it, vi } from 'vitest';

// In-memory feed store stand-in shared with the mock below.
const feedState: { items: Array<Record<string, unknown>>; published: Array<Record<string, unknown>> } = {
  items: [],
  published: [],
};

vi.mock('$server/feeds/store', () => ({
  getLatestFeed: async () => ({ payload: { items: feedState.items } }),
  publishFeed: async (_db: unknown, input: { payload: { items: Array<Record<string, unknown>> } }) => {
    feedState.published.push(input);
    feedState.items = input.payload.items;
    return { changed: true };
  },
}));

const { actions } = await import('./+page.server');

/** D1 stand-in: records every prepared statement's SQL + bound args. */
function fakeD1(log: Array<{ sql: string; args: unknown[] }>) {
  return {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        run: async () => {
          log.push({ sql, args });
          return {};
        },
        all: async () => ({ results: [] }),
        first: async () => null,
      }),
    }),
  };
}

const NO_PLATFORM = Symbol('no-platform');

function makeEvent(overrides: {
  user?: { id: string; email: string; isAdmin: boolean; username?: string | null; displayName?: string | null } | null;
  formData?: FormData;
  platform?: { env: { DB?: unknown } } | typeof NO_PLATFORM;
}) {
  return {
    locals: {
      user:
        overrides.user === undefined
          ? { id: 'admin-1', email: 'a@b.c', username: 'a', displayName: null, avatarUrl: null, isAdmin: true }
          : overrides.user,
      session: null,
      lucia: null,
    },
    url: new URL('https://shippie.app/admin/cannon'),
    request: overrides.formData
      ? new Request('https://shippie.app/admin/cannon', { method: 'POST', body: overrides.formData })
      : new Request('https://shippie.app/admin/cannon'),
    platform:
      overrides.platform === NO_PLATFORM
        ? undefined
        : overrides.platform === undefined
          ? { env: { DB: fakeD1([]) } }
          : overrides.platform,
    cookies: { get: () => undefined, set: () => undefined } as unknown,
    fetch: globalThis.fetch,
    params: {},
    setHeaders: () => undefined,
    isDataRequest: false,
    isSubRequest: false,
    route: { id: '/admin/cannon' },
  };
}

describe('admin/cannon verify action', () => {
  it('flips a pending contribution to verified via the DB binding', async () => {
    const log: Array<{ sql: string; args: unknown[] }> = [];
    const fd = new FormData();
    fd.append('id', 'contrib-1');
    const event = makeEvent({ formData: fd, platform: { env: { DB: fakeD1(log) } } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions.verify!(event as any);
    expect((result as { ok: boolean }).ok).toBe(true);
    expect(log).toHaveLength(1);
    expect(log[0].sql).toContain('UPDATE cannon_contributions');
    expect(log[0].sql).toContain("status = 'pending'");
    expect(log[0].args).toEqual(['verified', 'contrib-1']);
  });

  it('404s a signed-in non-admin (mirrors the precedent gate)', async () => {
    const fd = new FormData();
    fd.append('id', 'contrib-1');
    const event = makeEvent({
      user: { id: 'u1', email: 'u@x.y', username: 'u', displayName: null, isAdmin: false },
      formData: fd,
    });
    let thrown: { status?: number } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await actions.verify!(event as any);
    } catch (e) {
      thrown = e as { status?: number };
    }
    expect(thrown?.status).toBe(404);
  });

  it('redirects an unauthenticated visitor', async () => {
    const fd = new FormData();
    fd.append('id', 'contrib-1');
    const event = makeEvent({ user: null, formData: fd });
    let thrown: { status?: number; location?: string } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await actions.verify!(event as any);
    } catch (e) {
      thrown = e as { status?: number; location?: string };
    }
    expect(thrown?.status).toBe(303);
    expect(thrown?.location).toContain('/auth/login');
  });

  it('503s when admin but DB binding missing', async () => {
    const fd = new FormData();
    fd.append('id', 'contrib-1');
    const event = makeEvent({ formData: fd, platform: NO_PLATFORM });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions.verify!(event as any);
    expect((result as { status: number }).status).toBe(503);
  });

  it('400s on missing contribution id', async () => {
    const event = makeEvent({ formData: new FormData() });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions.verify!(event as any);
    expect((result as { status: number }).status).toBe(400);
  });
});

describe('admin/cannon reject action', () => {
  it('flips a pending contribution to rejected', async () => {
    const log: Array<{ sql: string; args: unknown[] }> = [];
    const fd = new FormData();
    fd.append('id', 'contrib-9');
    const event = makeEvent({ formData: fd, platform: { env: { DB: fakeD1(log) } } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions.reject!(event as any);
    expect((result as { ok: boolean }).ok).toBe(true);
    expect(log[0].args).toEqual(['rejected', 'contrib-9']);
  });

  it('404s a non-admin on reject', async () => {
    const fd = new FormData();
    fd.append('id', 'contrib-9');
    const event = makeEvent({
      user: { id: 'u1', email: 'u@x.y', username: 'u', displayName: null, isAdmin: false },
      formData: fd,
    });
    let thrown: { status?: number } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await actions.reject!(event as any);
    } catch (e) {
      thrown = e as { status?: number };
    }
    expect(thrown?.status).toBe(404);
  });
});

describe('admin/cannon publish-editorial action', () => {
  it('appends a url-bearing editorial card and never stamps verified', async () => {
    feedState.items = [];
    feedState.published = [];
    const fd = new FormData();
    fd.append('title', 'Stadium roof works confirmed');
    fd.append('summary', 'Maintenance scheduled across the summer break.');
    fd.append('source', 'Arsenal.com');
    fd.append('url', 'https://www.arsenal.com/news');
    fd.append('tag', 'club');
    const event = makeEvent({ formData: fd });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions['publish-editorial']!(event as any);
    expect((result as { ok: boolean }).ok).toBe(true);
    expect(feedState.published).toHaveLength(1);
    const items = (feedState.published[0] as { payload: { items: Array<Record<string, unknown>> } }).payload.items;
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://www.arsenal.com/news');
    expect(items[0].source).toBe('Arsenal.com');
    expect(items[0].verified).toBeUndefined();
  });

  it('400s when the url is not http(s)', async () => {
    const fd = new FormData();
    fd.append('title', 'Bad link');
    fd.append('summary', 'Body.');
    fd.append('source', 'Source');
    fd.append('url', 'javascript:alert(1)');
    const event = makeEvent({ formData: fd });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await actions['publish-editorial']!(event as any);
    expect((result as { status: number }).status).toBe(400);
  });

  it('404s a non-admin on publish-editorial', async () => {
    const fd = new FormData();
    fd.append('title', 'x');
    const event = makeEvent({
      user: { id: 'u1', email: 'u@x.y', username: 'u', displayName: null, isAdmin: false },
      formData: fd,
    });
    let thrown: { status?: number } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await actions['publish-editorial']!(event as any);
    } catch (e) {
      thrown = e as { status?: number };
    }
    expect(thrown?.status).toBe(404);
  });
});
