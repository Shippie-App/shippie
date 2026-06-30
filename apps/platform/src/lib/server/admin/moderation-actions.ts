/**
 * Shared moderation action logic for the unified admin inbox
 * (`/admin/moderation`) and the drops operations page (`/admin/drops`).
 *
 * Each function preserves the EXACT behaviour of the per-entity handler it was
 * extracted from — audit logging, KV enforcement, collection cascades and
 * report resolution all intact. The route `actions` thin-wrap these so the
 * mutation lives in one place and can be unit-tested directly.
 *
 *   feedback : setFeedbackStatus / bulkSetFeedbackStatus  (feedback_items)
 *   app      : setAppReportStatus / suspendAppFromReport   (app_reports + apps + KV)
 *   drop     : suspendDropFromReport / deleteDropFromReport (drops + drop_reports + collections)
 *
 * NB: these are NOT SvelteKit `actions` — they take an explicit `(env, admin,
 * form)` shape and return a small discriminated result so callers map them onto
 * `fail()` / `{ ok }`. Route files keep the `requireAdmin` + `fail` boilerplate.
 */
import type { D1Database, KVNamespace } from '@cloudflare/workers-types';
import { and, desc, eq, inArray, like, or, type SQL, type SQLWrapper } from 'drizzle-orm';
import { getDrizzleClient, schema } from '$server/db/client';
import { recordAudit } from '$server/admin/audit';
import { notifyMakerOfTakedown } from '$server/admin/notify-maker';
import { writeSuspension } from '$server/deploy/kv-write';
import { bustSuspensionCache } from '$server/wrapper/platform-client';
import { suspendDrop } from '$server/drops/service';
import { suspendCollection } from '$server/collections/service';
import type { AdminUser } from '$server/admin/auth';

type Drizzle = ReturnType<typeof getDrizzleClient>;

export type ModerationResult =
  | { ok: true; count?: number; noop?: boolean }
  | { ok: false; status: number; error: string };

// ── Feedback (feedback_items) ───────────────────────────────────────────────

export const FEEDBACK_STATUSES = new Set(['open', 'reviewing', 'hidden', 'resolved', 'spam']);

export async function setFeedbackStatus(
  db: Drizzle,
  admin: AdminUser,
  id: string,
  status: string,
): Promise<ModerationResult> {
  if (!id || !FEEDBACK_STATUSES.has(status)) return { ok: false, status: 400, error: 'invalid status' };

  const [before] = await db
    .select({ id: schema.feedbackItems.id, status: schema.feedbackItems.status })
    .from(schema.feedbackItems)
    .where(eq(schema.feedbackItems.id, id))
    .limit(1);
  if (!before) return { ok: false, status: 404, error: 'feedback not found' };

  await db
    .update(schema.feedbackItems)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(schema.feedbackItems.id, id));
  await recordAudit(db, {
    actorUserId: admin.id,
    action: 'feedback.moderate',
    targetTable: 'feedback_items',
    targetId: id,
    before: { status: before.status },
    after: { status },
  });
  return { ok: true };
}

export async function bulkSetFeedbackStatus(
  db: Drizzle,
  admin: AdminUser,
  ids: string[],
  status: string,
): Promise<ModerationResult> {
  if (!FEEDBACK_STATUSES.has(status)) return { ok: false, status: 400, error: 'invalid status' };
  if (ids.length === 0) return { ok: false, status: 400, error: 'no ids selected' };
  if (ids.length > 200) return { ok: false, status: 400, error: 'too many ids in one batch' };

  const before = await db
    .select({ id: schema.feedbackItems.id, status: schema.feedbackItems.status })
    .from(schema.feedbackItems)
    .where(inArray(schema.feedbackItems.id, ids));

  const now = new Date().toISOString();
  await db
    .update(schema.feedbackItems)
    .set({ status, updatedAt: now })
    .where(inArray(schema.feedbackItems.id, ids));

  // One audit row per item so the trail tells you which IDs changed in this
  // batch, not just "200 items changed at 12:34".
  for (const row of before) {
    if (row.status === status) continue;
    await recordAudit(db, {
      actorUserId: admin.id,
      action: 'feedback.moderate.bulk',
      targetTable: 'feedback_items',
      targetId: row.id,
      before: { status: row.status },
      after: { status },
    });
  }
  return { ok: true, count: before.length };
}

// ── App reports (app_reports → apps + KV kill switch) ───────────────────────

export const APP_REPORT_STATUSES = new Set(['open', 'reviewing', 'actioned', 'dismissed']);

export async function setAppReportStatus(
  db: Drizzle,
  admin: AdminUser,
  id: string,
  status: string,
): Promise<ModerationResult> {
  if (!id) return { ok: false, status: 400, error: 'missing report id' };
  if (!APP_REPORT_STATUSES.has(status)) return { ok: false, status: 400, error: 'invalid status' };

  const [before] = await db
    .select({ id: schema.appReports.id, status: schema.appReports.status })
    .from(schema.appReports)
    .where(eq(schema.appReports.id, id))
    .limit(1);
  if (!before) return { ok: false, status: 404, error: 'report not found' };
  if (before.status === status) return { ok: true, noop: true };

  const now = new Date().toISOString();
  await db
    .update(schema.appReports)
    .set({ status, reviewedBy: admin.id, reviewedAt: now })
    .where(eq(schema.appReports.id, id));

  await recordAudit(db, {
    actorUserId: admin.id,
    action: 'admin.report.set_status',
    targetTable: 'app_reports',
    targetId: id,
    before: { status: before.status },
    after: { status },
  });
  return { ok: true };
}

/**
 * Take a reported app offline via the Phase-1 kill switch (writeSuspension KV
 * flag → access gate 451), mark the report 'actioned', reserve the slug, and
 * notify the maker. Mirrors the original /admin/reports `suspend` action.
 */
export async function suspendAppFromReport(
  env: { DB: D1Database; CACHE?: KVNamespace },
  db: Drizzle,
  admin: AdminUser,
  id: string,
): Promise<ModerationResult> {
  if (!id) return { ok: false, status: 400, error: 'missing report id' };

  const [report] = await db
    .select({ id: schema.appReports.id, appId: schema.appReports.appId, slug: schema.appReports.slug })
    .from(schema.appReports)
    .where(eq(schema.appReports.id, id))
    .limit(1);
  if (!report) return { ok: false, status: 404, error: 'report not found' };

  const [app] = await db
    .select({ id: schema.apps.id, slug: schema.apps.slug, makerId: schema.apps.makerId })
    .from(schema.apps)
    .where(eq(schema.apps.id, report.appId))
    .limit(1);
  if (!app) return { ok: false, status: 404, error: 'app not found' };

  // SAFETY: enforcement reaches the live serving layer via the dedicated
  // suspended KV key (access gate → 451). Fail loud if KV is unavailable.
  const cache = env.CACHE;
  if (!cache) {
    return { ok: false, status: 503, error: 'enforcement cache unavailable — app NOT taken offline; retry' };
  }
  const now = new Date().toISOString();
  const suspensionReason = 'policy_violation';
  try {
    await writeSuspension(cache, app.slug, suspensionReason);
    bustSuspensionCache(app.slug);
  } catch (err) {
    console.error('[admin.report.suspend] KV enforcement failed', {
      slug: app.slug,
      err: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, status: 500, error: 'enforcement write failed — app state uncertain; retry' };
  }

  await db
    .update(schema.apps)
    .set({
      isArchived: true,
      suspensionReason,
      suspendedAt: now,
      suspendedBy: admin.id,
      takedownReason: 'Suspended from an abuse report.',
      updatedAt: now,
    } as Record<string, unknown>)
    .where(eq(schema.apps.id, app.id));

  // Reserve the slug so the maker can't redeploy the same name to reset the
  // case (mirrors the /admin suspend path; released on unarchive).
  try {
    await env.DB.prepare('INSERT OR IGNORE INTO reserved_slugs (slug, reason) VALUES (?, ?)')
      .bind(app.slug, `suspension:${suspensionReason}`)
      .run();
  } catch (err) {
    console.warn('[admin.report.suspend] reserved_slugs insert failed', {
      slug: app.slug,
      err: err instanceof Error ? err.message : String(err),
    });
  }

  await db
    .update(schema.appReports)
    .set({ status: 'actioned', reviewedBy: admin.id, reviewedAt: now })
    .where(eq(schema.appReports.id, id));

  await recordAudit(db, {
    actorUserId: admin.id,
    action: 'admin.report.suspend',
    targetTable: 'apps',
    targetId: app.id,
    before: { isArchived: false },
    after: { isArchived: true, suspensionReason, fromReport: id },
  });

  await notifyMakerOfTakedown(env as never, db, {
    appId: app.id,
    slug: app.slug,
    makerId: app.makerId,
    reason: 'Suspended from an abuse report.',
    suspensionReason,
  });

  return { ok: true };
}

// ── Drop reports (drops + drop_reports + collection cascade) ─────────────────

/**
 * Metadata-only lookup of the collection a card-drop is linked to. Selects the
 * `collection_id` foreign key — never any submission content.
 */
async function linkedCollectionId(db: D1Database, dropId: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT collection_id FROM drops WHERE id = ? LIMIT 1`)
    .bind(dropId)
    .first<{ collection_id: string | null }>();
  return row?.collection_id ?? null;
}

/**
 * Suspend a drop via the kill-switch service (purges KV state), cascade to the
 * linked collection, and action any open reports for that drop. Identical to
 * the original /admin/drops `suspend` action body.
 */
export async function suspendDropFromReport(
  env: { DB: D1Database; CACHE?: KVNamespace },
  dropId: string,
  reason: string,
): Promise<ModerationResult> {
  if (!dropId) return { ok: false, status: 400, error: 'missing drop id' };

  const result = await suspendDrop({ db: env.DB, kv: env.CACHE, id: dropId, reason });
  if (!result.ok) return { ok: false, status: result.status, error: result.error };

  const collectionId = await linkedCollectionId(env.DB, dropId);
  if (collectionId) {
    await suspendCollection({ db: env.DB, kv: env.CACHE, id: collectionId, reason });
  }

  // A14: action any open reports for this drop so they're not orphaned.
  await env.DB.prepare(
    `UPDATE drop_reports SET status = 'actioned' WHERE drop_id = ? AND status = 'open'`,
  )
    .bind(dropId)
    .run();

  return { ok: true };
}

/**
 * Admin delete a drop: deleteDrop requires owner/token (an admin lacks both),
 * so set state directly + purge cached state, suspend the linked collection,
 * and resolve open reports. Identical to the original /admin/drops `delete`.
 */
export async function deleteDropFromReport(
  env: { DB: D1Database; CACHE?: KVNamespace },
  dropId: string,
): Promise<ModerationResult> {
  if (!dropId) return { ok: false, status: 400, error: 'missing drop id' };

  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE drops SET state = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(now, now, dropId)
    .run();
  await env.CACHE?.delete(`drops:${dropId}:state`);

  const collectionId = await linkedCollectionId(env.DB, dropId);
  if (collectionId) {
    await suspendCollection({ db: env.DB, kv: env.CACHE, id: collectionId, reason: 'drop_deleted' });
  }

  // A14: resolve any open reports for this drop.
  await env.DB.prepare(
    `UPDATE drop_reports SET status = 'resolved' WHERE drop_id = ? AND status = 'open'`,
  )
    .bind(dropId)
    .run();

  return { ok: true };
}

// ── Coffee share moderation ─────────────────────────────────────────────────

export const COFFEE_SHARE_STATUSES = new Set(['visible', 'hidden', 'removed']);

export type CoffeeShareReportRow = {
  shareId: string;
  handle: string | null;
  kind: string;
  title: string;
  shareStatus: string;
  reportCount: number;
  latestReportAt: number;
};

/**
 * Load coffee share reports grouped by share — one row per reported share,
 * newest-first by the most recent report. Mirrors `loadDropReportQueue`.
 * Uses raw D1 (no Drizzle schema for raw-SQL tables).
 */
export async function loadCoffeeShareReportQueue(
  db: D1Database,
): Promise<CoffeeShareReportRow[]> {
  const res = await db
    .prepare(
      `SELECT s.id AS share_id, s.handle, s.kind, s.title,
              s.status AS share_status, s.report_count,
              MAX(r.created_at) AS latest_report_at
       FROM coffee_share_reports r
       JOIN coffee_shares s ON s.id = r.share_id
       GROUP BY s.id
       ORDER BY latest_report_at DESC
       LIMIT 200`,
    )
    .all<{
      share_id: string;
      handle: string | null;
      kind: string;
      title: string;
      share_status: string;
      report_count: number;
      latest_report_at: number;
    }>();
  return (res.results ?? []).map((row) => ({
    shareId: row.share_id,
    handle: row.handle,
    kind: row.kind,
    title: row.title,
    shareStatus: row.share_status,
    reportCount: row.report_count,
    latestReportAt: row.latest_report_at,
  }));
}

/**
 * Update a coffee share's moderation status. Uses raw D1 (like all coffee_shares
 * mutations — no Drizzle schema entry for this table).
 */
export async function setCoffeeShareStatus(
  db: D1Database,
  shareId: string,
  status: string,
): Promise<ModerationResult> {
  if (!shareId || !COFFEE_SHARE_STATUSES.has(status)) {
    return { ok: false, status: 400, error: 'invalid status' };
  }
  await db
    .prepare('UPDATE coffee_shares SET status = ?1, updated_at = ?2 WHERE id = ?3')
    .bind(status, Date.now(), shareId)
    .run();
  return { ok: true };
}

// ── Palate recipe share moderation ──────────────────────────────────────────

export const PALATE_SHARE_STATUSES = new Set(['visible', 'hidden', 'removed']);

export type PalateShareReportRow = {
  shareId: string;
  handle: string | null;
  kind: string;
  title: string;
  shareStatus: string;
  reportCount: number;
  latestReportAt: number;
};

/**
 * Load palate recipe share reports grouped by share — one row per reported
 * share, newest-first by the most recent report. Mirrors
 * `loadCoffeeShareReportQueue`. Uses raw D1 (no Drizzle schema for raw-SQL tables).
 */
export async function loadPalateShareReportQueue(
  db: D1Database,
): Promise<PalateShareReportRow[]> {
  const res = await db
    .prepare(
      `SELECT s.id AS share_id, s.handle, s.kind, s.title,
              s.status AS share_status, s.report_count,
              MAX(r.created_at) AS latest_report_at
       FROM palate_recipe_share_reports r
       JOIN palate_recipe_shares s ON s.id = r.share_id
       GROUP BY s.id
       ORDER BY latest_report_at DESC
       LIMIT 200`,
    )
    .all<{
      share_id: string;
      handle: string | null;
      kind: string;
      title: string;
      share_status: string;
      report_count: number;
      latest_report_at: number;
    }>();
  return (res.results ?? []).map((row) => ({
    shareId: row.share_id,
    handle: row.handle,
    kind: row.kind,
    title: row.title,
    shareStatus: row.share_status,
    reportCount: row.report_count,
    latestReportAt: row.latest_report_at,
  }));
}

/**
 * Update a palate recipe share's moderation status. Uses raw D1 (like all
 * palate_recipe_shares mutations — no Drizzle schema entry for this table).
 */
export async function setPalateShareStatus(
  db: D1Database,
  shareId: string,
  status: string,
): Promise<ModerationResult> {
  if (!shareId || !PALATE_SHARE_STATUSES.has(status)) {
    return { ok: false, status: 400, error: 'invalid status' };
  }
  await db
    .prepare('UPDATE palate_recipe_shares SET status = ?1, updated_at = ?2 WHERE id = ?3')
    .bind(status, Date.now(), shareId)
    .run();
  return { ok: true };
}

// ── Inbox load queries ──────────────────────────────────────────────────────

export type FeedbackRow = {
  id: string;
  appId: string;
  appName: string | null;
  appSlug: string | null;
  makerEmail: string | null;
  type: string;
  status: string;
  rating: number | null;
  title: string | null;
  body: string | null;
  voteCount: number | null;
  metadata: unknown;
  createdAt: string;
  updatedAt: string;
};

export type AppReportRow = {
  id: string;
  appId: string;
  slug: string;
  appName: string | null;
  appArchived: boolean | null;
  reason: string;
  detail: string | null;
  status: string;
  moderationFlags: string[] | null;
  reporterUsername: string | null;
  createdAt: string;
};

export type DropReportRow = {
  id: string;
  dropId: string;
  reason: string;
  detail: string | null;
  status: string;
  createdAt: string;
  dropTitle: string | null;
  dropState: string | null;
};

export async function loadFeedbackQueue(
  db: Drizzle,
  filters: { status: string; q: string; appSlug: string },
): Promise<FeedbackRow[]> {
  const conditions: (SQL | SQLWrapper)[] = [];
  if (filters.status !== 'all' && FEEDBACK_STATUSES.has(filters.status)) {
    conditions.push(eq(schema.feedbackItems.status, filters.status));
  }
  if (filters.appSlug) conditions.push(eq(schema.apps.slug, filters.appSlug));
  if (filters.q) {
    const needle = `%${filters.q}%`;
    const text = or(
      like(schema.feedbackItems.title, needle),
      like(schema.feedbackItems.body, needle),
      like(schema.feedbackItems.externalUserDisplay, needle),
      like(schema.users.email, needle),
    );
    if (text) conditions.push(text);
  }

  const baseQuery = db
    .select({
      id: schema.feedbackItems.id,
      appId: schema.feedbackItems.appId,
      appName: schema.apps.name,
      appSlug: schema.apps.slug,
      makerEmail: schema.users.email,
      type: schema.feedbackItems.type,
      status: schema.feedbackItems.status,
      rating: schema.feedbackItems.rating,
      title: schema.feedbackItems.title,
      body: schema.feedbackItems.body,
      voteCount: schema.feedbackItems.voteCount,
      metadata: schema.feedbackItems.metadata,
      createdAt: schema.feedbackItems.createdAt,
      updatedAt: schema.feedbackItems.updatedAt,
    })
    .from(schema.feedbackItems)
    .innerJoin(schema.apps, eq(schema.apps.id, schema.feedbackItems.appId))
    .innerJoin(schema.users, eq(schema.users.id, schema.apps.makerId));

  const filtered = conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;
  return (await filtered.orderBy(desc(schema.feedbackItems.createdAt)).limit(200)) as FeedbackRow[];
}

export async function loadAppReportQueue(
  db: Drizzle,
  filters: { status: string; q: string },
): Promise<AppReportRow[]> {
  const conditions: SQL[] = [];
  if (filters.status !== 'all') conditions.push(eq(schema.appReports.status, filters.status));
  if (filters.q.length > 0) {
    const needle = `%${filters.q.replace(/[%_]/g, (c) => `\\${c}`)}%`;
    const orCond = or(like(schema.appReports.slug, needle), like(schema.appReports.detail, needle));
    if (orCond) conditions.push(orCond);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select({
      id: schema.appReports.id,
      appId: schema.appReports.appId,
      slug: schema.appReports.slug,
      appName: schema.apps.name,
      appArchived: schema.apps.isArchived,
      reason: schema.appReports.reason,
      detail: schema.appReports.detail,
      status: schema.appReports.status,
      moderationFlags: schema.appReports.moderationFlags,
      reporterUsername: schema.users.username,
      createdAt: schema.appReports.createdAt,
    })
    .from(schema.appReports)
    .leftJoin(schema.apps, eq(schema.apps.id, schema.appReports.appId))
    .leftJoin(schema.users, eq(schema.users.id, schema.appReports.reporterUserId))
    .where(where)
    .orderBy(desc(schema.appReports.createdAt))
    .limit(300);
  return rows as AppReportRow[];
}

// ── Cannon take-flags (cannon_reports → cannon_takes) ───────────────────────

export const CANNON_TAKE_STATUSES = new Set(['removed', 'visible', 'hidden']);

export type CannonReportRow = {
  takeId: string;
  handle: string;
  text: string;
  takeStatus: string;
  reportCount: number;
  reasons: string;
  lastReportedAt: number;
};

/**
 * Cannon flag queue (metadata only — joins cannon_reports to cannon_takes for
 * the take text, handle, and grouped reasons; never reads ciphertext or PII).
 * Status filter: 'open' (default) = takes not yet removed; 'all' = everything.
 */
export async function loadCannonReportQueue(
  db: D1Database,
  status: string,
): Promise<CannonReportRow[]> {
  const allStatuses = status !== 'open';
  const sql = allStatuses
    ? `SELECT r.take_id, t.handle, t.text, t.status AS take_status,
              COUNT(*) AS report_count,
              GROUP_CONCAT(DISTINCT r.reason) AS reasons,
              MAX(r.created_at) AS last_reported_at
       FROM cannon_reports r
       INNER JOIN cannon_takes t ON t.id = r.take_id
       GROUP BY r.take_id
       ORDER BY last_reported_at DESC
       LIMIT 200`
    : `SELECT r.take_id, t.handle, t.text, t.status AS take_status,
              COUNT(*) AS report_count,
              GROUP_CONCAT(DISTINCT r.reason) AS reasons,
              MAX(r.created_at) AS last_reported_at
       FROM cannon_reports r
       INNER JOIN cannon_takes t ON t.id = r.take_id
       WHERE t.status != 'removed'
       GROUP BY r.take_id
       ORDER BY last_reported_at DESC
       LIMIT 200`;
  const res = await db
    .prepare(sql)
    .all<{
      take_id: string;
      handle: string;
      text: string;
      take_status: string;
      report_count: number;
      reasons: string;
      last_reported_at: number;
    }>();
  return (res.results ?? []).map((row) => ({
    takeId: row.take_id,
    handle: row.handle,
    text: row.text,
    takeStatus: row.take_status,
    reportCount: row.report_count,
    reasons: row.reasons,
    lastReportedAt: row.last_reported_at,
  }));
}

/**
 * Flip a cannon take's status. Valid target statuses: 'removed' | 'visible' | 'hidden'
 * (the moderation UI only sends 'removed' / 'visible'). Raw-D1 so it emits no audit
 * row itself; the `/admin/moderation` `cannon-take-status` action records the audit
 * via a Drizzle client after this resolves (peer-consistent moderation trail).
 */
export async function setCannonTakeStatus(
  db: D1Database,
  takeId: string,
  status: string,
): Promise<ModerationResult> {
  if (!takeId) return { ok: false, status: 400, error: 'missing take id' };
  if (!CANNON_TAKE_STATUSES.has(status)) return { ok: false, status: 400, error: 'invalid status' };

  const take = await db
    .prepare('SELECT id, status FROM cannon_takes WHERE id = ?1')
    .bind(takeId)
    .first<{ id: string; status: string }>();
  if (!take) return { ok: false, status: 404, error: 'take not found' };
  if (take.status === status) return { ok: true, noop: true };

  await db
    .prepare('UPDATE cannon_takes SET status = ?1 WHERE id = ?2')
    .bind(status, takeId)
    .run();

  return { ok: true };
}

/**
 * Drop reports queue (metadata only — joins to drops for title/state, never to
 * file blobs). Open by default to match the original /admin/drops queue.
 */
export async function loadDropReportQueue(
  db: D1Database,
  status: string,
): Promise<DropReportRow[]> {
  const openOnly = status === 'open';
  const sql = openOnly
    ? `SELECT r.id, r.drop_id, r.reason, r.detail, r.status, r.created_at, d.title AS drop_title, d.state AS drop_state
       FROM drop_reports r LEFT JOIN drops d ON d.id = r.drop_id
       WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`
    : `SELECT r.id, r.drop_id, r.reason, r.detail, r.status, r.created_at, d.title AS drop_title, d.state AS drop_state
       FROM drop_reports r LEFT JOIN drops d ON d.id = r.drop_id
       ORDER BY r.created_at DESC LIMIT 200`;
  const res = await db
    .prepare(sql)
    .all<{
      id: string;
      drop_id: string;
      reason: string;
      detail: string | null;
      status: string;
      created_at: string;
      drop_title: string | null;
      drop_state: string | null;
    }>();
  return (res.results ?? []).map((row) => ({
    id: row.id,
    dropId: row.drop_id,
    reason: row.reason,
    detail: row.detail,
    status: row.status,
    createdAt: row.created_at,
    dropTitle: row.drop_title,
    dropState: row.drop_state,
  }));
}
