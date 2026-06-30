/**
 * /admin/cannon — fan-contribution moderation surface (Cannon W3).
 *
 * Fan contributions (cannon_contributions, migration 0083) land PENDING and are
 * never shown publicly until a human verifies them. Until now they were
 * moderated by direct DB mutation; this is the admin queue that replaces that.
 *
 * Mirrors the admin/drops precedent:
 *  - `load` is gated by requireAdmin and degrades gracefully (no DB binding →
 *    empty payload + `unavailable` notice).
 *  - Every action re-checks requireAdmin (SvelteKit actions don't inherit the
 *    parent load's gate) and returns fail(503) when the DB binding is missing,
 *    fail(400) on bad input.
 *
 * Testable helpers live in the sibling ./contributions module — a bare helper
 * export from this route file would fail `bun run build`.
 */
import { fail } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { getLatestFeed, publishFeed } from '$server/feeds/store';
import {
  buildEditorialItem,
  countByKind,
  groupByKind,
  mergeEditorial,
  type ContributionRow,
  type EditorialItem,
  type KindGroup,
  type PendingCounts,
} from './contributions';

interface ContribDbRow {
  id: string;
  kind: string;
  subject_id: string;
  body: string;
  status: string;
  created_at: string;
}

function toRow(r: ContribDbRow): ContributionRow {
  return {
    id: r.id,
    kind: r.kind,
    subjectId: r.subject_id,
    body: r.body,
    status: r.status,
    createdAt: r.created_at,
  };
}

export interface AdminCannonData {
  pending: KindGroup[];
  counts: PendingCounts;
  recent: ContributionRow[];
  unavailable?: string;
}

const EMPTY: AdminCannonData = {
  pending: [],
  counts: { total: 0, byKind: {} },
  recent: [],
};

export const load: PageServerLoad = async (event): Promise<AdminCannonData> => {
  await requireAdmin(event);
  const db = event.platform?.env.DB as D1Database | undefined;
  if (!db) return { ...EMPTY, unavailable: 'database unavailable' };

  try {
    const pendingResult = await db
      .prepare(
        `SELECT id, kind, subject_id, body, status, created_at
         FROM cannon_contributions
         WHERE status = 'pending'
         ORDER BY created_at DESC
         LIMIT 200`,
      )
      .all<ContribDbRow>();

    const recentResult = await db
      .prepare(
        `SELECT id, kind, subject_id, body, status, created_at
         FROM cannon_contributions
         WHERE status IN ('verified', 'rejected')
         ORDER BY created_at DESC
         LIMIT 40`,
      )
      .all<ContribDbRow>();

    const pendingRows = (pendingResult.results ?? []).map(toRow);
    const recentRows = (recentResult.results ?? []).map(toRow);

    return {
      pending: groupByKind(pendingRows),
      counts: countByKind(pendingRows),
      recent: recentRows,
    };
  } catch (err) {
    console.error('[admin.cannon] load failed', err);
    return { ...EMPTY, unavailable: 'cannon_contributions table unavailable' };
  }
};

/** Flip a pending contribution to a terminal status. Returns the rows-changed. */
async function setStatus(
  db: D1Database,
  id: string,
  next: 'verified' | 'rejected',
): Promise<void> {
  await db
    .prepare(
      `UPDATE cannon_contributions SET status = ?1 WHERE id = ?2 AND status = 'pending'`,
    )
    .bind(next, id)
    .run();
}

export const actions: Actions = {
  verify: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB as D1Database | undefined;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    if (!id) return fail(400, { error: 'missing contribution id' });

    await setStatus(db, id, 'verified');
    return { ok: true, action: 'verify' as const };
  },

  reject: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB as D1Database | undefined;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const id = String(form.get('id') ?? '');
    if (!id) return fail(400, { error: 'missing contribution id' });

    await setStatus(db, id, 'rejected');
    return { ok: true, action: 'reject' as const };
  },

  'publish-editorial': async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB as D1Database | undefined;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const built = buildEditorialItem({
      title: form.get('title'),
      summary: form.get('summary'),
      url: form.get('url'),
      source: form.get('source'),
      tag: form.get('tag'),
    });
    if ('error' in built) return fail(400, { error: built.error });

    const env = await getLatestFeed(db, 'cannon', 'news');
    const existing = ((env?.payload as { items?: EditorialItem[] } | undefined)?.items ?? []) as EditorialItem[];
    const items = mergeEditorial(existing, built.item);

    const now = Date.now();
    await publishFeed(db, {
      appSlug: 'cannon',
      feedId: 'news',
      dataSchema: 'cannon.news.v1',
      payload: { items },
      source: { kind: 'manual', name: 'editorial' },
      updatedAt: new Date(now).toISOString(),
      nowMs: now,
    });

    return { ok: true, action: 'publish-editorial' as const };
  },
};
