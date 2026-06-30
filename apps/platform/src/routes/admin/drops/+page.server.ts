import { fail } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { unsuspendDrop } from '$server/drops/service';
import {
  adminCollectionStats,
  suspendCollection,
  unsuspendCollection,
  type AdminCollectionStats,
} from '$server/collections/service';
import { dropOverview, type DropOverview } from '$server/analytics/drilldown';
import { deleteDropFromReport, suspendDropFromReport } from '$server/admin/moderation-actions';

type StatsRow = {
  total: number;
  live: number;
  expired: number;
  deleted: number;
  suspended: number;
  shareable: number;
  sealed: number;
  total_bytes: number;
  total_files: number;
  last_24h: number;
};

export type AdminDropSourceRow = {
  source: string;
  count: number;
  totalBytes: number;
};

export type AdminDropRecentRow = {
  id: string;
  title: string | null;
  privacy: string;
  source: string;
  state: string;
  scanStatus: string;
  totalBytes: number;
  fileCount: number;
  expiresAt: string;
  createdAt: string;
};

/**
 * A card-drop joined to the collection it gathers responses into. Metadata
 * ONLY: `responseCount` is a COUNT over `collection_submissions`, never the
 * encrypted blobs. `adminIsReader` flags whether the admin account owns the
 * collection (the named-reader path that *could* decrypt) — surfacing the
 * boundary honestly without building reader-decrypt here.
 */
export type AdminCardTrafficRow = {
  dropId: string;
  dropTitle: string | null;
  dropState: string;
  collectionId: string;
  ownerUserId: string | null;
  kind: string;
  collectionState: string;
  responseCount: number;
  expiresAt: string | null;
  createdAt: string | null;
  adminIsReader: boolean;
};

export type AdminCardsTraffic = {
  /** Lifecycle activity summary across collection-backed drops. */
  activity: { created: number; live: number; expired: number; suspended: number };
  rows: AdminCardTrafficRow[];
  collectionStats: AdminCollectionStats;
};

export type AdminDropsData = {
  stats: StatsRow;
  bySource: AdminDropSourceRow[];
  recent: AdminDropRecentRow[];
  /** Count of open drop_reports — surfaced as a cross-link to the unified inbox. */
  openReportCount: number;
  cardsTraffic: AdminCardsTraffic;
  unavailable?: string;
};

const EMPTY_STATS: StatsRow = {
  total: 0,
  live: 0,
  expired: 0,
  deleted: 0,
  suspended: 0,
  shareable: 0,
  sealed: 0,
  total_bytes: 0,
  total_files: 0,
  last_24h: 0,
};

const EMPTY_CARDS_TRAFFIC: AdminCardsTraffic = {
  activity: { created: 0, live: 0, expired: 0, suspended: 0 },
  rows: [],
  collectionStats: {
    total: 0,
    open: 0,
    closed: 0,
    expired: 0,
    suspended: 0,
    totalSubmissions: 0,
    last24h: 0,
  },
};

export const load: PageServerLoad = async (event): Promise<AdminDropsData> => {
  const adminUser = await requireAdmin(event);
  const db = event.platform?.env.DB;
  if (!db)
    return {
      stats: EMPTY_STATS,
      bySource: [],
      recent: [],
      openReportCount: 0,
      cardsTraffic: EMPTY_CARDS_TRAFFIC,
      unavailable: 'database unavailable',
    };

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  try {
    const stats = await db.prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN state = 'live' THEN 1 ELSE 0 END) AS live,
        SUM(CASE WHEN state = 'expired' THEN 1 ELSE 0 END) AS expired,
        SUM(CASE WHEN state = 'deleted' THEN 1 ELSE 0 END) AS deleted,
        SUM(CASE WHEN state = 'suspended' THEN 1 ELSE 0 END) AS suspended,
        SUM(CASE WHEN privacy = 'shareable' THEN 1 ELSE 0 END) AS shareable,
        SUM(CASE WHEN privacy = 'sealed' THEN 1 ELSE 0 END) AS sealed,
        COALESCE(SUM(total_bytes), 0) AS total_bytes,
        COALESCE(SUM(file_count), 0) AS total_files,
        SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last_24h
       FROM drops`,
    ).bind(since24h).first<StatsRow>();

    const sourceResult = await db.prepare(
      `SELECT source, COUNT(*) AS count, COALESCE(SUM(total_bytes), 0) AS total_bytes
       FROM drops
       WHERE created_at >= ?
       GROUP BY source
       ORDER BY count DESC`,
    ).bind(since24h).all<{ source: string; count: number; total_bytes: number }>();

    const recentResult = await db.prepare(
      `SELECT id, title, privacy, source, state, scan_status, total_bytes, file_count, expires_at, created_at
       FROM drops
       ORDER BY created_at DESC
       LIMIT 80`,
    ).all<{
      id: string;
      title: string | null;
      privacy: string;
      source: string;
      state: string;
      scan_status: string;
      total_bytes: number;
      file_count: number;
      expires_at: string;
      created_at: string;
    }>();

    // The open drop-reports QUEUE now lives in the unified moderation inbox
    // (/admin/moderation?tab=drop-reports). Here we keep only a COUNT so the
    // operations page can cross-link to the backlog without re-rendering it.
    const reportCountRow = await db
      .prepare(`SELECT COUNT(*) AS c FROM drop_reports WHERE status = 'open'`)
      .first<{ c: number }>();

    // Unified cards & collections traffic: card-drops joined to the collection
    // they gather responses into. METADATA ONLY — `response_count` is a COUNT
    // over collection_submissions; the encrypted `blob` is never selected here.
    const trafficResult = await db.prepare(
      `SELECT
        d.id AS drop_id,
        d.title AS drop_title,
        d.state AS drop_state,
        c.id AS collection_id,
        c.owner_user_id AS owner_user_id,
        c.kind AS kind,
        c.state AS collection_state,
        c.expires_at AS expires_at,
        c.created_at AS created_at,
        COUNT(s.id) AS response_count
       FROM drops d
       JOIN collections c ON c.id = d.collection_id
       LEFT JOIN collection_submissions s ON s.collection_id = c.id
       WHERE d.collection_id IS NOT NULL
       GROUP BY d.id
       ORDER BY c.created_at DESC
       LIMIT 200`,
    ).all<{
      drop_id: string;
      drop_title: string | null;
      drop_state: string;
      collection_id: string;
      owner_user_id: string | null;
      kind: string;
      collection_state: string;
      expires_at: string | null;
      created_at: string | null;
      response_count: number;
    }>();

    const collectionStats = await adminCollectionStats({ db });

    const trafficRows: AdminCardTrafficRow[] = (trafficResult.results ?? []).map((row) => ({
      dropId: row.drop_id,
      dropTitle: row.drop_title,
      dropState: row.drop_state,
      collectionId: row.collection_id,
      ownerUserId: row.owner_user_id ?? null,
      kind: row.kind,
      collectionState: row.collection_state,
      responseCount: Number(row.response_count ?? 0),
      expiresAt: row.expires_at ?? null,
      createdAt: row.created_at ?? null,
      // Named-reader path: only the collection owner can decrypt. If the admin
      // is that owner they could read as a reader; otherwise content is opaque.
      adminIsReader: !!row.owner_user_id && row.owner_user_id === adminUser.id,
    }));

    const activity = trafficRows.reduce(
      (acc, row) => {
        acc.created += 1;
        if (row.collectionState === 'open' || row.collectionState === 'closed') acc.live += 1;
        if (row.collectionState === 'expired') acc.expired += 1;
        if (row.collectionState === 'suspended') acc.suspended += 1;
        return acc;
      },
      { created: 0, live: 0, expired: 0, suspended: 0 },
    );

    return {
      stats: normalizeStats(stats),
      cardsTraffic: { activity, rows: trafficRows, collectionStats },
      openReportCount: Number(reportCountRow?.c ?? 0),
      bySource: (sourceResult.results ?? []).map((row) => ({
        source: row.source,
        count: Number(row.count ?? 0),
        totalBytes: Number(row.total_bytes ?? 0),
      })),
      recent: (recentResult.results ?? []).map((row) => ({
        id: row.id,
        // For a sealed drop the title is the one author-controlled plaintext
        // field; don't surface it on the aggregate admin list (it can carry
        // PII). Reported drops still show it in openReports for triage.
        title: row.privacy === 'sealed' ? null : row.title,
        privacy: row.privacy,
        source: row.source,
        state: row.state,
        scanStatus: row.scan_status,
        totalBytes: Number(row.total_bytes ?? 0),
        fileCount: Number(row.file_count ?? 0),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
    };
  } catch (err) {
    console.error('[admin.drops] aggregate load failed', err instanceof Error ? err.message : String(err));
    return {
      stats: EMPTY_STATS,
      bySource: [],
      recent: [],
      openReportCount: 0,
      cardsTraffic: EMPTY_CARDS_TRAFFIC,
      unavailable: 'drops table unavailable',
    };
  }
};

export const actions: Actions = {
  // Drop lifecycle suspend — kill-switch + collection cascade + report action.
  // Behaviour lives in the shared helper so the unified inbox's "Suspend drop"
  // and this operations button run the EXACT same path.
  suspend: async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    const reason = String(form.get('reason') ?? '').trim() || 'policy';

    const result = await suspendDropFromReport({ DB: env.DB, CACHE: env.CACHE }, id, reason);
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  unsuspend: async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    if (!id) return fail(400, { error: 'missing drop id' });

    const result = await unsuspendDrop({ db: env.DB, kv: env.CACHE, id });
    if (!result.ok) return fail(result.status, { error: result.error });

    // Mirror suspend: lift the linked collection's suspension too.
    const collectionId = await linkedCollectionId(env.DB, id);
    if (collectionId) {
      await unsuspendCollection({ db: env.DB, kv: env.CACHE, id: collectionId });
    }
    return { ok: true };
  },

  // Admin delete — direct state write + collection suspend + report resolve.
  // Shared with the unified inbox's "Delete drop".
  delete: async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');

    const result = await deleteDropFromReport({ DB: env.DB, CACHE: env.CACHE }, id);
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  // Per-drop metadata drawer (WS-G handoff). Returns the dropOverview surface —
  // state, privacy, version/file counts, scan status, open-report count. METADATA
  // ONLY; never reads file content.
  overview: async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    if (!id) return fail(400, { error: 'missing drop id' });
    const overview: DropOverview = await dropOverview({ db: env.DB, dropId: id });
    return { ok: true, overviewId: id, overview };
  },

  // Suspend a collection-backed card straight from the cards panel (operates on
  // the collection id directly). Kills the write inbox + purges KV state.
  'suspend-collection': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const collectionId = String(form.get('collectionId') ?? '');
    const reason = String(form.get('reason') ?? '').trim() || 'policy';
    if (!collectionId) return fail(400, { error: 'missing collection id' });
    const result = await suspendCollection({ db: env.DB, kv: env.CACHE, id: collectionId, reason });
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  'unsuspend-collection': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const collectionId = String(form.get('collectionId') ?? '');
    if (!collectionId) return fail(400, { error: 'missing collection id' });
    const result = await unsuspendCollection({ db: env.DB, kv: env.CACHE, id: collectionId });
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  // Extend a collection's TTL by N days (default 30). Metadata-only write; never
  // touches submission content.
  'extend-ttl': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const collectionId = String(form.get('collectionId') ?? '');
    if (!collectionId) return fail(400, { error: 'missing collection id' });
    const days = Math.max(1, Math.min(365, Number(form.get('days') ?? 30) || 30));
    const newExpiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `UPDATE collections SET expires_at = ?, state = CASE WHEN state = 'expired' THEN 'open' ELSE state END WHERE id = ?`,
    )
      .bind(newExpiry, collectionId)
      .run();
    await env.CACHE?.delete(`collections:${collectionId}:state`);
    return { ok: true, expiresAt: newExpiry };
  },

  // Force-expire a collection now: closes the inbox immediately. TTL purge will
  // sweep the row + its submissions on the next cron tick.
  'force-expire': async (event) => {
    await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB) return fail(503, { error: 'database unavailable' });
    const form = await event.request.formData();
    const collectionId = String(form.get('collectionId') ?? '');
    if (!collectionId) return fail(400, { error: 'missing collection id' });
    await env.DB.prepare(
      `UPDATE collections SET state = 'expired', expires_at = ? WHERE id = ?`,
    )
      .bind(new Date().toISOString(), collectionId)
      .run();
    await env.CACHE?.delete(`collections:${collectionId}:state`);
    return { ok: true };
  },
};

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

function normalizeStats(row: StatsRow | null): StatsRow {
  if (!row) return EMPTY_STATS;
  return {
    total: Number(row.total ?? 0),
    live: Number(row.live ?? 0),
    expired: Number(row.expired ?? 0),
    deleted: Number(row.deleted ?? 0),
    suspended: Number(row.suspended ?? 0),
    shareable: Number(row.shareable ?? 0),
    sealed: Number(row.sealed ?? 0),
    total_bytes: Number(row.total_bytes ?? 0),
    total_files: Number(row.total_files ?? 0),
    last_24h: Number(row.last_24h ?? 0),
  };
}
