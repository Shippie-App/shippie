/**
 * /admin/moderation (unified inbox) + /admin/reports (redirect) route tests.
 *
 * The moderation route is a thin wrapper over $server/admin/moderation-actions
 * (helper logic is unit-tested separately), so here we pin:
 *   - the auth gate runs first (non-admin 404, unauthenticated 303),
 *   - each tab's action dispatches to the right helper with parsed formdata,
 *   - the load fans out all five queues + tab-scoped filters,
 *   - /admin/reports 308-redirects to ?tab=app-reports, preserving deep links.
 */
import { describe, expect, it, vi } from 'vitest';

const calls: Array<{ fn: string; args: unknown[] }> = [];
function spy(fn: string, ret: unknown = { ok: true }) {
  return (...args: unknown[]) => {
    calls.push({ fn, args });
    return Promise.resolve(ret);
  };
}

vi.mock('$server/db/client', () => ({
  getDrizzleClient: () => ({}),
  schema: {},
}));

vi.mock('$server/admin/audit', () => ({
  recordAudit: spy('recordAudit', undefined),
}));

vi.mock('$server/admin/moderation-actions', () => ({
  FEEDBACK_STATUSES: new Set(['open', 'reviewing', 'hidden', 'resolved', 'spam']),
  APP_REPORT_STATUSES: new Set(['open', 'reviewing', 'actioned', 'dismissed']),
  COFFEE_SHARE_STATUSES: new Set(['visible', 'hidden', 'removed']),
  PALATE_SHARE_STATUSES: new Set(['visible', 'hidden', 'removed']),
  loadFeedbackQueue: spy('loadFeedbackQueue', [{ id: 'fb-1' }]),
  loadAppReportQueue: spy('loadAppReportQueue', [{ id: 'r-1' }, { id: 'r-2' }]),
  loadDropReportQueue: spy('loadDropReportQueue', []),
  loadCoffeeShareReportQueue: spy('loadCoffeeShareReportQueue', [
    { shareId: 'cs-1', handle: 'Tester', kind: 'bag', title: 'Ethiopia', shareStatus: 'hidden', reportCount: 2, latestReportAt: 9999 },
  ]),
  loadPalateShareReportQueue: spy('loadPalateShareReportQueue', [
    { shareId: 'ps-1', handle: 'Cook', kind: 'recipe', title: 'Miso Soup', shareStatus: 'hidden', reportCount: 2, latestReportAt: 8888 },
  ]),
  loadCannonReportQueue: spy('loadCannonReportQueue', [{ takeId: 'tk-1', handle: 'NorthBankNelson', text: 'spicy take', takeStatus: 'hidden', reportCount: 3, reasons: 'abuse', lastReportedAt: 1700000000000 }]),
  setFeedbackStatus: spy('setFeedbackStatus'),
  bulkSetFeedbackStatus: spy('bulkSetFeedbackStatus', { ok: true, count: 3 }),
  setAppReportStatus: spy('setAppReportStatus'),
  suspendAppFromReport: spy('suspendAppFromReport'),
  suspendDropFromReport: spy('suspendDropFromReport'),
  deleteDropFromReport: spy('deleteDropFromReport'),
  setCoffeeShareStatus: spy('setCoffeeShareStatus'),
  setPalateShareStatus: spy('setPalateShareStatus'),
  setCannonTakeStatus: spy('setCannonTakeStatus'),
}));

const { load, actions } = await import('./+page.server');
const reports = await import('../reports/+page.server');
type ModerationData = import('./+page.server').ModerationData;

function event(opts: {
  isAdmin?: boolean;
  signedIn?: boolean;
  search?: string;
  form?: Record<string, string | string[]>;
}) {
  const url = new URL(`https://shippie.app/admin/moderation${opts.search ?? ''}`);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.form ?? {})) {
    if (Array.isArray(v)) v.forEach((x) => body.append(k, x));
    else body.append(k, v);
  }
  return {
    locals: {
      user:
        opts.signedIn === false
          ? null
          : { id: 'admin-1', email: 'a@b.c', username: 'a', displayName: null, isAdmin: opts.isAdmin ?? true },
    },
    url,
    platform: { env: { DB: {}, CACHE: {} } },
    request: new Request('https://shippie.app/admin/moderation', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }),
  } as never;
}

describe('admin/moderation auth gate', () => {
  it('404s a non-admin load', async () => {
    await expect(load(event({ isAdmin: false }))).rejects.toMatchObject({ status: 404 });
  });
  it('303s an unauthenticated load', async () => {
    await expect(load(event({ signedIn: false }))).rejects.toMatchObject({ status: 303 });
  });
  it('404s a non-admin action', async () => {
    await expect(actions['feedback-status'](event({ isAdmin: false, form: { id: 'x', status: 'hidden' } }))).rejects.toMatchObject({ status: 404 });
  });
});

describe('admin/moderation load', () => {
  it('fans out all six queues with counts', async () => {
    calls.length = 0;
    const data = (await load(event({ search: '?tab=feedback' }))) as ModerationData;
    expect(data.tab).toBe('feedback');
    expect(data.counts).toMatchObject({
      feedback: 1,
      appReports: 2,
      dropReports: 0,
      coffeeShareReports: 1,
      palateShareReports: 1,
      cannonReports: 1,
    });
    expect(calls.map((c) => c.fn).sort()).toEqual([
      'loadAppReportQueue',
      'loadCannonReportQueue',
      'loadCoffeeShareReportQueue',
      'loadDropReportQueue',
      'loadFeedbackQueue',
      'loadPalateShareReportQueue',
    ]);
  });

  it('defaults the report tabs to status=open', async () => {
    const data = (await load(event({ search: '?tab=app-reports' }))) as ModerationData;
    expect(data.tab).toBe('app-reports');
    expect(data.filters.status).toBe('open');
  });
});

describe('admin/moderation actions dispatch', () => {
  it('feedback-status → setFeedbackStatus(id, status)', async () => {
    calls.length = 0;
    const res = await actions['feedback-status'](event({ form: { id: 'fb-1', status: 'hidden' } }));
    expect(res).toMatchObject({ ok: true });
    expect(calls[0].fn).toBe('setFeedbackStatus');
    expect(calls[0].args).toEqual(expect.arrayContaining(['fb-1', 'hidden']));
  });

  it('feedback-bulk collects multiple ids', async () => {
    calls.length = 0;
    const res = await actions['feedback-bulk'](event({ form: { id: ['a', 'b', 'c'], status: 'spam' } }));
    expect(res).toMatchObject({ ok: true, count: 3 });
    expect(calls[0].fn).toBe('bulkSetFeedbackStatus');
    expect(calls[0].args[2]).toEqual(['a', 'b', 'c']);
  });

  it('app-report-status → setAppReportStatus', async () => {
    calls.length = 0;
    await actions['app-report-status'](event({ form: { id: 'r-1', status: 'actioned' } }));
    expect(calls[0].fn).toBe('setAppReportStatus');
  });

  it('app-suspend → suspendAppFromReport (kill switch path)', async () => {
    calls.length = 0;
    await actions['app-suspend'](event({ form: { id: 'r-1' } }));
    expect(calls[0].fn).toBe('suspendAppFromReport');
  });

  it('drop-suspend → suspendDropFromReport with reason default', async () => {
    calls.length = 0;
    await actions['drop-suspend'](event({ form: { id: 'drp-1' } }));
    expect(calls[0].fn).toBe('suspendDropFromReport');
    expect(calls[0].args).toContain('drp-1');
  });

  it('drop-delete → deleteDropFromReport', async () => {
    calls.length = 0;
    await actions['drop-delete'](event({ form: { id: 'drp-1' } }));
    expect(calls[0].fn).toBe('deleteDropFromReport');
  });

  it('coffee-share-status → setCoffeeShareStatus(id, status)', async () => {
    calls.length = 0;
    const res = await actions['coffee-share-status'](
      event({ form: { id: 'cs-1', status: 'removed' } }),
    );
    expect(res).toMatchObject({ ok: true });
    const setCall = calls.find((c) => c.fn === 'setCoffeeShareStatus');
    expect(setCall).toBeDefined();
    expect(setCall!.args).toContain('cs-1');
    expect(setCall!.args).toContain('removed');
  });

  it('cannon-take-status → setCannonTakeStatus(takeId, removed)', async () => {
    calls.length = 0;
    const res = await actions['cannon-take-status'](event({ form: { id: 'tk-1', status: 'removed' } }));
    expect(res).toMatchObject({ ok: true });
    expect(calls[0].fn).toBe('setCannonTakeStatus');
    expect(calls[0].args).toEqual(expect.arrayContaining(['tk-1', 'removed']));
  });

  it('cannon-take-status → setCannonTakeStatus(takeId, visible)', async () => {
    calls.length = 0;
    await actions['cannon-take-status'](event({ form: { id: 'tk-1', status: 'visible' } }));
    expect(calls[0].fn).toBe('setCannonTakeStatus');
    expect(calls[0].args).toEqual(expect.arrayContaining(['tk-1', 'visible']));
  });

  it('palate-share-status → setPalateShareStatus(id, status)', async () => {
    calls.length = 0;
    const res = await actions['palate-share-status'](
      event({ form: { id: 'ps-1', status: 'removed' } }),
    );
    expect(res).toMatchObject({ ok: true });
    const setCall = calls.find((c) => c.fn === 'setPalateShareStatus');
    expect(setCall).toBeDefined();
    expect(setCall!.args).toContain('ps-1');
    expect(setCall!.args).toContain('removed');
  });
});

describe('admin/moderation coffee-reports tab', () => {
  it('loads coffeeShareReports and includes them in counts', async () => {
    calls.length = 0;
    const data = (await load(event({ search: '?tab=coffee-reports' }))) as ModerationData;
    expect(data.tab).toBe('coffee-reports');
    expect(data.coffeeShareReports).toHaveLength(1);
    expect(data.coffeeShareReports[0].shareId).toBe('cs-1');
    expect(data.counts.coffeeShareReports).toBe(1);
  });
});

describe('admin/moderation recipe-reports tab', () => {
  it('loads palateShareReports and includes them in counts', async () => {
    calls.length = 0;
    const data = (await load(event({ search: '?tab=recipe-reports' }))) as ModerationData;
    expect(data.tab).toBe('recipe-reports');
    expect(data.palateShareReports).toHaveLength(1);
    expect(data.palateShareReports[0].shareId).toBe('ps-1');
    expect(data.counts.palateShareReports).toBe(1);
  });
});

describe('admin/moderation cannon-reports tab', () => {
  it('loads cannonReports and includes them in counts', async () => {
    calls.length = 0;
    const data = (await load(event({ search: '?tab=cannon-reports' }))) as ModerationData;
    expect(data.tab).toBe('cannon-reports');
    expect(data.cannonReports).toHaveLength(1);
    expect(data.cannonReports[0].takeId).toBe('tk-1');
    expect(data.counts.cannonReports).toBe(1);
  });
});

describe('admin/reports redirect', () => {
  function redirEvent(search: string, isAdmin = true) {
    return {
      locals: { user: { id: 'admin-1', email: 'a@b.c', username: 'a', displayName: null, isAdmin } },
      url: new URL(`https://shippie.app/admin/reports${search}`),
    } as never;
  }

  // SvelteKit Redirect/HttpError store status + location as NON-enumerable
  // props, so toMatchObject can't see them — catch and read directly.
  async function caught(run: () => unknown): Promise<{ status?: number; location?: string }> {
    try {
      await run();
    } catch (e) {
      return e as { status?: number; location?: string };
    }
    throw new Error('expected a throw');
  }

  it('308-redirects to ?tab=app-reports', async () => {
    const e = await caught(() => reports.load(redirEvent('')));
    expect(e.status).toBe(308);
    expect(e.location).toBe('/admin/moderation?tab=app-reports');
  });

  it('preserves status + q deep links', async () => {
    const e = await caught(() => reports.load(redirEvent('?status=reviewing&q=evil')));
    expect(e.status).toBe(308);
    expect(e.location).toContain('status=reviewing');
    expect(e.location).toContain('q=evil');
  });

  it('still gates non-admins (404)', async () => {
    const e = await caught(() => reports.load(redirEvent('', false)));
    expect(e.status).toBe(404);
  });
});
