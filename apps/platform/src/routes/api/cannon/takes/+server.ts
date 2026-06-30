/**
 * GET  /api/cannon/takes?thread=MATCH&match=…&anonKey=… -> { takes, dampener? }
 * GET  /api/cannon/takes?parent=<id>&anonKey=…           -> { replies }
 * POST /api/cannon/takes {handle,anonKey,thread,text,matchId?,parentId?} -> { take } (201)
 *
 * The North Bank feed for The Cannon. Backed by cannon_takes in the shared
 * platform D1. CORS-open like /api/golazo/scores; the showcase degrades to its
 * seeded local feed when this is unreachable.
 *
 * Values built into the data, not just the UI:
 *  - Appreciation only (`up`); no downvote, no per-author tally.
 *  - Single-level "Add to this" replies (a reply can't be replied to).
 *  - Open moderation: reported-hidden takes return a redacted stub (no text);
 *    server-removed takes return nothing.
 *  - Pile-on dampener: surfaces when one player is drawing a burst, and slows
 *    further takes naming him — never hides anything.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  CANNON_PLAYER_NAMES,
  COMPOSE_COOLDOWN_MS,
  DAMPENER,
  INLINE_REPLIES,
  LIST_LIMIT,
  MAX_TEXT,
  REPORT_HIDE_THRESHOLD,
  THREADS,
  cannonRateLimited as cannonRateLimitedSync,
  cannonRateLimitedDurable,
  containsBlockedTerm,
  cors,
  isAllowedHandle,
  isValidAnonKey,
  isValidMatchId,
  matchIsClosed,
  parentRejection,
  playerUnderHeat,
  publicReplyStub,
  publicTake,
  type TakeRow,
} from '$lib/server/cannon';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

const TAKE_COLS = 'id, handle, thread, text, match_id, parent_id, up, down, created_at';

/** Build the anonKey → 'up' map for a set of take ids (appreciation only). */
async function myAppreciations(
  db: D1Database,
  anonKey: string | null,
  ids: string[],
): Promise<Map<string, 'up'>> {
  const mine = new Map<string, 'up'>();
  if (!isValidAnonKey(anonKey) || ids.length === 0) return mine;
  const placeholders = ids.map((_, i) => `?${i + 2}`).join(',');
  const votes = (
    await db
      .prepare(`SELECT take_id, dir FROM cannon_votes WHERE anon_key = ?1 AND take_id IN (${placeholders})`)
      .bind(anonKey, ...ids)
      .all()
  ).results as unknown as Array<{ take_id: string; dir: number }>;
  for (const v of votes ?? []) if (v.dir === 1) mine.set(v.take_id, 'up');
  return mine;
}

/** A single-level take can in theory accrue unlimited replies; cap the fetch at
 *  REPLY_LIMIT so the downstream `myAppreciations` IN(...) can't exceed D1's
 *  100-binding-per-statement cap (anonKey + ids). Newest 100 wins. */
const REPLY_LIMIT = 100;

async function repliesFor(db: D1Database, parentId: string): Promise<TakeRow[]> {
  const rows = ((
    await db
      .prepare(`SELECT ${TAKE_COLS} FROM cannon_takes WHERE status = 'visible' AND archived_at IS NULL AND parent_id = ?1 ORDER BY created_at DESC LIMIT ?2`)
      .bind(parentId, REPLY_LIMIT)
      .all()
  ).results ?? []) as unknown as TakeRow[];
  // Fetched newest-first to keep the cap recent; the drawer/inline display
  // expects ascending order, so restore it here.
  return rows.reverse();
}

/**
 * Batched form of repliesFor — one query for ALL parent ids instead of N
 * sequential round-trips (the feed has up to LIST_LIMIT=50 top-level takes).
 * Groups newest-first, caps per parent at REPLY_LIMIT, restores ascending order.
 */
async function repliesForMany(db: D1Database, parentIds: string[]): Promise<Map<string, TakeRow[]>> {
  const map = new Map<string, TakeRow[]>();
  if (parentIds.length === 0) return map;
  const placeholders = parentIds.map((_, i) => `?${i + 1}`).join(',');
  const rows = ((
    await db
      .prepare(
        `SELECT ${TAKE_COLS} FROM cannon_takes WHERE status = 'visible' AND archived_at IS NULL AND parent_id IN (${placeholders}) ORDER BY created_at DESC`,
      )
      .bind(...parentIds)
      .all()
  ).results ?? []) as unknown as Array<TakeRow & { parent_id: string | null }>;
  for (const row of rows) {
    const pid = row.parent_id;
    if (!pid) continue;
    const arr = map.get(pid) ?? [];
    if (arr.length < REPLY_LIMIT) arr.push(row); // newest-first, capped
    map.set(pid, arr);
  }
  for (const [pid, arr] of map) map.set(pid, arr.reverse()); // ascending for display
  return map;
}

export const GET: RequestHandler = async ({ url, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ takes: [] }, { headers: cors });

  const anonKey = url.searchParams.get('anonKey');

  // ── Reply drawer: the full reply list for one take ──────────────────────────
  const parent = url.searchParams.get('parent');
  if (parent) {
    if (parent.length > 64) return json({ replies: [] }, { headers: cors });
    const replies = await repliesFor(db, parent);
    const mine = await myAppreciations(db, anonKey, replies.map((r) => r.id));
    return json(
      { replies: replies.map((r) => publicTake(r, mine.get(r.id) ?? null)) },
      { headers: cors },
    );
  }

  // ── Thread list: top-level takes, newest first ──────────────────────────────
  const thread = url.searchParams.get('thread');
  const match = url.searchParams.get('match');

  const where: string[] = ["status = 'visible'", 'archived_at IS NULL', 'parent_id IS NULL'];
  const binds: unknown[] = [];
  if (thread && THREADS.has(thread)) {
    where.push('thread = ?');
    binds.push(thread);
  }
  if (isValidMatchId(match)) {
    where.push('match_id = ?');
    binds.push(match);
  }
  binds.push(LIST_LIMIT);
  const visible = ((
    await db
      .prepare(`SELECT ${TAKE_COLS} FROM cannon_takes WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`)
      .bind(...binds)
      .all()
  ).results ?? []) as unknown as TakeRow[];

  // Reported-hidden stubs (open moderation). Same scope as the visible list.
  const hWhere: string[] = ["status = 'hidden'", 'archived_at IS NULL', 'parent_id IS NULL', 'report_count >= ?'];
  const hBinds: unknown[] = [REPORT_HIDE_THRESHOLD];
  if (thread && THREADS.has(thread)) {
    hWhere.push('thread = ?');
    hBinds.push(thread);
  }
  if (isValidMatchId(match)) {
    hWhere.push('match_id = ?');
    hBinds.push(match);
  }
  hBinds.push(LIST_LIMIT);
  const hidden = ((
    await db
      .prepare(`SELECT id, report_count, created_at FROM cannon_takes WHERE ${hWhere.join(' AND ')} ORDER BY created_at DESC LIMIT ?`)
      .bind(...hBinds)
      .all()
  ).results ?? []) as unknown as Array<{ id: string; report_count: number; created_at: number }>;

  // Inline the latest few replies per top-level take — one batched query.
  const replyMap = await repliesForMany(db, visible.map((t) => t.id));

  // Resolve "my appreciation" for top-level takes only — at most LIST_LIMIT+1
  // bound params, safely under D1's 100-binding-per-statement cap. Inline reply
  // highlight is cosmetic and is recomputed by the ?parent= drawer.
  const mine = await myAppreciations(db, anonKey, visible.map((t) => t.id));

  const takes = visible.map((t) => {
    const replies = replyMap.get(t.id) ?? [];
    const inlined = replies.slice(-INLINE_REPLIES).map((r) => publicTake(r, null));
    return publicTake(t, mine.get(t.id) ?? null, { replyCount: replies.length, replies: inlined });
  });

  // Merge stubs into the stream by recency so honesty sits where the take was.
  const merged = [
    ...takes.map((t) => ({ sort: t.createdAt, value: t as unknown })),
    ...hidden.map((h) => ({ sort: h.created_at, value: publicReplyStub(h) as unknown })),
  ]
    .sort((a, b) => b.sort - a.sort)
    .slice(0, LIST_LIMIT)
    .map((e) => e.value);

  // Pile-on dampener (only meaningful within a match thread).
  let dampener: { player: string } | undefined;
  if (isValidMatchId(match)) {
    const recent = ((
      await db
        .prepare('SELECT text, created_at, anon_key FROM cannon_takes WHERE match_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC LIMIT 200')
        .bind(match, Date.now() - DAMPENER.windowMs)
        .all()
    ).results ?? []) as unknown as Array<{ text: string; created_at: number; anon_key: string }>;
    const hot = playerUnderHeat(recent, CANNON_PLAYER_NAMES, Date.now());
    if (hot) dampener = { player: hot };
  }

  return json({ takes: merged, ...(dampener ? { dampener } : {}) }, { headers: cors });
};

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  // Durable cross-isolate rate limit for the highest-abuse write path.
  // When CACHE is unavailable (local dev / unit tests) falls back to the
  // cheap in-memory limiter so existing IP-gate behaviour is preserved.
  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await cannonRateLimitedDurable(request, 'take', kv)
    : cannonRateLimitedSync(request, 'take');
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { handle, anonKey, thread, text, matchId, parentId } = body;
  if (!isAllowedHandle(handle)) {
    return json({ error: 'invalid-handle' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }

  // A reply inherits its parent's thread + match; a top-level take declares them.
  let effThread: string;
  let effMatch: string | null;
  let parentRef: string | null = null;
  if (parentId != null) {
    if (typeof parentId !== 'string' || parentId.length === 0 || parentId.length > 64) {
      return json({ error: 'invalid-parent' }, { status: 400, headers: cors });
    }
    const p = await db
      .prepare('SELECT id, status, parent_id, thread, match_id FROM cannon_takes WHERE id = ?1')
      .bind(parentId)
      .first<{ id: string; status: string; parent_id: string | null; thread: string; match_id: string | null }>();
    const rej = parentRejection(p);
    if (rej) return json({ error: rej }, { status: 400, headers: cors });
    effThread = p!.thread;
    effMatch = p!.match_id ?? null;
    parentRef = p!.id;
  } else {
    if (typeof thread !== 'string' || !THREADS.has(thread)) {
      return json({ error: 'invalid-thread' }, { status: 400, headers: cors });
    }
    if (matchId != null && !isValidMatchId(matchId)) {
      return json({ error: 'invalid-match' }, { status: 400, headers: cors });
    }
    effThread = thread;
    effMatch = matchId == null ? null : (matchId as string);
  }

  // §2.3 — a match in the book is closed to new posts (top-level or reply). One
  // cheap, index-backed check; the new row would otherwise re-populate a thread
  // we just archived. The composer routes the fan to the general room.
  if (effMatch && (await matchIsClosed(db, effMatch))) {
    return json({ error: 'match-closed' }, { status: 409, headers: cors });
  }

  if (typeof text !== 'string' || text.trim().length === 0) {
    return json({ error: 'empty-text' }, { status: 400, headers: cors });
  }
  const trimmed = text.trim();
  if (trimmed.length > MAX_TEXT) {
    return json({ error: 'text-too-long', max: MAX_TEXT }, { status: 400, headers: cors });
  }
  if (containsBlockedTerm(trimmed)) {
    return json({ error: 'blocked-language' }, { status: 400, headers: cors });
  }

  const now = Date.now();
  const last = await db
    .prepare('SELECT created_at FROM cannon_takes WHERE anon_key = ?1 ORDER BY created_at DESC LIMIT 1')
    .bind(anonKey)
    .first<{ created_at: number }>();
  if (last && now - last.created_at < COMPOSE_COOLDOWN_MS) {
    return json({ error: 'cooldown' }, { status: 429, headers: cors });
  }

  // Pile-on dampener: if one player is under heat and this take names him, slow
  // this author's posts about him. Nothing is hidden — only paced.
  if (effMatch) {
    const recent = ((
      await db
        .prepare('SELECT text, created_at, anon_key FROM cannon_takes WHERE match_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC LIMIT 200')
        .bind(effMatch, now - DAMPENER.windowMs)
        .all()
    ).results ?? []) as unknown as Array<{ text: string; created_at: number; anon_key: string }>;
    const hot = playerUnderHeat(recent, CANNON_PLAYER_NAMES, now);
    if (hot && trimmed.toLowerCase().includes(hot.toLowerCase())) {
      const mineHot = recent.filter(
        (r) => r.anon_key === anonKey && r.text.toLowerCase().includes(hot.toLowerCase()),
      );
      if (mineHot.some((r) => now - r.created_at < DAMPENER.playerCooldownMs)) {
        return json({ error: 'player-cooldown', player: hot }, { status: 429, headers: cors });
      }
    }
  }

  const id = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO cannon_takes (id, handle, anon_key, thread, text, match_id, parent_id, status, report_count, up, down, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'visible', 0, 0, 0, ?8)",
    )
    .bind(id, handle, anonKey, effThread, trimmed, effMatch, parentRef, now)
    .run();

  const row: TakeRow = {
    id,
    handle: handle as string,
    thread: effThread,
    text: trimmed,
    match_id: effMatch,
    parent_id: parentRef,
    up: 0,
    down: 0,
    created_at: now,
  };
  return json({ take: publicTake(row, null) }, { status: 201, headers: cors });
};

/**
 * DELETE /api/cannon/takes {takeId, anonKey} -> { ok: true }
 * A fan deletes their OWN take. Ownership is the app-issued anonKey matching
 * the take's author key — not the handle (handles aren't proof of identity).
 * Soft-delete (status 'removed') so it leaves the public feed entirely.
 */
export const DELETE: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  let body: { takeId?: unknown; anonKey?: unknown };
  try {
    body = (await request.json()) as { takeId?: unknown; anonKey?: unknown };
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { takeId, anonKey } = body;
  if (typeof takeId !== 'string' || takeId.length === 0 || takeId.length > 64) {
    return json({ error: 'invalid-take' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }

  const take = await db
    .prepare('SELECT id, anon_key, status FROM cannon_takes WHERE id = ?1')
    .bind(takeId)
    .first<{ id: string; anon_key: string; status: string }>();
  if (!take || take.status === 'removed') {
    return json({ error: 'not-found' }, { status: 404, headers: cors });
  }
  if (take.anon_key !== anonKey) {
    // Not yours — never reveal whose it is.
    return json({ error: 'not-yours' }, { status: 403, headers: cors });
  }

  await db.prepare("UPDATE cannon_takes SET status = 'removed' WHERE id = ?1").bind(takeId).run();
  return json({ ok: true }, { headers: cors });
};
