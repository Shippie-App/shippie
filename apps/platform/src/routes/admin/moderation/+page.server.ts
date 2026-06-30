/**
 * /admin/moderation — UNIFIED moderation inbox.
 *
 * One page, one queue per moderation tab, each with its open backlog count and
 * real actions. All mutation logic lives in
 * `$server/admin/moderation-actions` so it's shared with /admin/drops and
 * unit-tested directly; the actions below are thin `requireAdmin` + `fail`
 * wrappers that preserve each entity's distinct behaviour and audit trail.
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { recordAudit } from '$server/admin/audit';
import { getDrizzleClient } from '$server/db/client';
import {
  bulkSetFeedbackStatus,
  deleteDropFromReport,
  loadAppReportQueue,
  loadCannonReportQueue,
  loadCoffeeShareReportQueue,
  loadDropReportQueue,
  loadFeedbackQueue,
  loadPalateShareReportQueue,
  setAppReportStatus,
  setCannonTakeStatus,
  setCoffeeShareStatus,
  setFeedbackStatus,
  setPalateShareStatus,
  suspendAppFromReport,
  suspendDropFromReport,
  type AppReportRow,
  type CannonReportRow,
  type CoffeeShareReportRow,
  type DropReportRow,
  type FeedbackRow,
  type ModerationResult,
  type PalateShareReportRow,
} from '$server/admin/moderation-actions';

export type ModerationTab =
  | 'feedback'
  | 'app-reports'
  | 'drop-reports'
  | 'coffee-reports'
  | 'recipe-reports'
  | 'cannon-reports';
const TABS = new Set<ModerationTab>([
  'feedback',
  'app-reports',
  'drop-reports',
  'coffee-reports',
  'recipe-reports',
  'cannon-reports',
]);

function parseTab(raw: string | null): ModerationTab {
  return TABS.has(raw as ModerationTab) ? (raw as ModerationTab) : 'feedback';
}

export type ModerationData = {
  tab: ModerationTab;
  filters: { status: string; q: string; appSlug: string };
  feedback: FeedbackRow[];
  appReports: AppReportRow[];
  dropReports: DropReportRow[];
  coffeeShareReports: CoffeeShareReportRow[];
  palateShareReports: PalateShareReportRow[];
  cannonReports: CannonReportRow[];
  counts: {
    feedback: number;
    appReports: number;
    dropReports: number;
    coffeeShareReports: number;
    palateShareReports: number;
    cannonReports: number;
  };
};

/** Map a helper result onto a SvelteKit action return (fail vs ok). */
function toActionResult(res: ModerationResult) {
  if (!res.ok) return fail(res.status, { error: res.error });
  const { ok, count, noop } = res;
  return { ok, ...(count != null ? { count } : {}), ...(noop ? { noop } : {}) };
}

export const load: PageServerLoad = async (event): Promise<ModerationData> => {
  await requireAdmin(event);
  const url = event.url;
  const tab = parseTab(url.searchParams.get('tab'));
  const filters = {
    status: (url.searchParams.get('status') ?? (tab === 'feedback' ? 'all' : 'open')).toLowerCase(),
    q: (url.searchParams.get('q') ?? '').trim(),
    appSlug: (url.searchParams.get('appSlug') ?? '').trim(),
  };

  if (!event.platform?.env.DB) {
    return {
      tab,
      filters,
      feedback: [],
      appReports: [],
      dropReports: [],
      coffeeShareReports: [],
      palateShareReports: [],
      cannonReports: [],
      counts: {
        feedback: 0,
        appReports: 0,
        dropReports: 0,
        coffeeShareReports: 0,
        palateShareReports: 0,
        cannonReports: 0,
      },
    };
  }
  const db = getDrizzleClient(event.platform.env.DB);
  const d1 = event.platform.env.DB;

  // Active tab gets its filtered queue; the inactive tabs still get their OPEN
  // queue so the tab badges show real backlog counts at a glance.
  const [feedback, appReports, dropReports, coffeeShareReports, palateShareReports, cannonReports] =
    await Promise.all([
      loadFeedbackQueue(db, tab === 'feedback' ? filters : { status: 'open', q: '', appSlug: '' }),
      loadAppReportQueue(db, tab === 'app-reports' ? filters : { status: 'open', q: '' }),
      loadDropReportQueue(d1, tab === 'drop-reports' ? filters.status : 'open'),
      loadCoffeeShareReportQueue(d1),
      loadPalateShareReportQueue(d1),
      loadCannonReportQueue(d1, tab === 'cannon-reports' ? filters.status : 'open'),
    ]);

  return {
    tab,
    filters,
    feedback,
    appReports,
    dropReports,
    coffeeShareReports,
    palateShareReports,
    cannonReports,
    counts: {
      feedback: feedback.length,
      appReports: appReports.length,
      dropReports: dropReports.length,
      coffeeShareReports: coffeeShareReports.length,
      palateShareReports: palateShareReports.length,
      cannonReports: cannonReports.length,
    },
  };
};

export const actions: Actions = {
  // ── Feedback ──────────────────────────────────────────────────────────────
  'feedback-status': async (event) => {
    const admin = await requireAdmin(event);
    if (!event.platform?.env.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const db = getDrizzleClient(event.platform.env.DB);
    return toActionResult(
      await setFeedbackStatus(db, admin, String(form.get('id') ?? ''), String(form.get('status') ?? '')),
    );
  },

  'feedback-bulk': async (event) => {
    const admin = await requireAdmin(event);
    if (!event.platform?.env.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const ids = form
      .getAll('id')
      .map((v) => String(v).trim())
      .filter((v) => v.length > 0);
    const db = getDrizzleClient(event.platform.env.DB);
    return toActionResult(await bulkSetFeedbackStatus(db, admin, ids, String(form.get('status') ?? '')));
  },

  // ── App reports ─────────────────────────────────────────────────────────--
  'app-report-status': async (event) => {
    const admin = await requireAdmin(event);
    if (!event.platform?.env.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const db = getDrizzleClient(event.platform.env.DB);
    return toActionResult(
      await setAppReportStatus(db, admin, String(form.get('id') ?? ''), String(form.get('status') ?? '')),
    );
  },

  'app-suspend': async (event) => {
    const admin = await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const db = getDrizzleClient(env.DB);
    return toActionResult(
      await suspendAppFromReport({ DB: env.DB, CACHE: env.CACHE }, db, admin, String(form.get('id') ?? '')),
    );
  },

  // ── Drop reports ────────────────────────────────────────────────────────--
  'drop-suspend': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const reason = String(form.get('reason') ?? '').trim() || 'policy';
    return toActionResult(
      await suspendDropFromReport({ DB: env.DB, CACHE: env.CACHE }, String(form.get('id') ?? ''), reason),
    );
  },

  'drop-delete': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    return toActionResult(
      await deleteDropFromReport({ DB: env.DB, CACHE: env.CACHE }, String(form.get('id') ?? '')),
    );
  },

  // ── Coffee share reports ─────────────────────────────────────────────────--
  'coffee-share-status': async (event) => {
    const admin = await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    const status = String(form.get('status') ?? '');
    const result = await setCoffeeShareStatus(env.DB, id, status);
    if (result.ok) {
      // Best-effort audit — never fail the action if the audit write fails.
      try {
        await recordAudit(getDrizzleClient(env.DB), {
          actorUserId: admin.id,
          action: 'coffee.share.moderate',
          targetTable: 'coffee_shares',
          targetId: id,
          after: { status },
        });
      } catch {
        // non-fatal
      }
    }
    return toActionResult(result);
  },

  // ── Palate recipe share reports ──────────────────────────────────────────--
  'palate-share-status': async (event) => {
    const admin = await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    const status = String(form.get('status') ?? '');
    const result = await setPalateShareStatus(env.DB, id, status);
    if (result.ok) {
      // Best-effort audit — never fail the action if the audit write fails.
      try {
        await recordAudit(getDrizzleClient(env.DB), {
          actorUserId: admin.id,
          action: 'palate.share.moderate',
          targetTable: 'palate_recipe_shares',
          targetId: id,
          after: { status },
        });
      } catch {
        // non-fatal
      }
    }
    return toActionResult(result);
  },

  // ── Cannon take flags ───────────────────────────────────────────────────---
  'cannon-take-status': async (event) => {
    const admin = await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    const status = String(form.get('status') ?? '');
    const result = await setCannonTakeStatus(env.DB, id, status);
    // Audit content-moderation actions like their peers (feedback/app-reports).
    // setCannonTakeStatus is raw-D1 so we log here where a Drizzle client exists.
    // Best-effort: audit.ts already treats a failed audit insert as acceptable.
    if (result.ok) {
      try {
        await recordAudit(getDrizzleClient(env.DB), {
          actorUserId: admin.id,
          action: 'cannon.take.moderate',
          targetTable: 'cannon_takes',
          targetId: id,
          after: { status },
        });
      } catch {
        // non-fatal — the take status already changed; the audit is supplementary
      }
    }
    return toActionResult(result);
  },
};
