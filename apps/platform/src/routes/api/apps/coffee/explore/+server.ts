/**
 * GET /api/apps/coffee/explore?process=&origin=&q=&kind=&cursor=
 *   → { items: SharePublic[], nextCursor?: string }
 *
 * Returns visible shares only, newest-first, paginated with an opaque cursor.
 * The cursor encodes (created_at, id) as base64 JSON so ties at the same
 * millisecond are broken deterministically without re-fetching duplicates.
 *
 * Hidden and removed shares are never returned regardless of filters.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import { EXPLORE_PAGE, coffeeRateLimited, cors } from '$lib/server/coffee';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export interface SharePublic {
  id: string;
  handle: string | null;
  kind: string;
  title: string;
  process: string | null;
  origin: string | null;
  payload: string;
  created_at: number;
  updated_at: number;
}

interface CursorPayload {
  ts: number;
  id: string;
}

function encodeCursor(ts: number, id: string): string {
  return btoa(JSON.stringify({ ts, id } satisfies CursorPayload));
}

function decodeCursor(raw: string): CursorPayload | null {
  try {
    const parsed = JSON.parse(atob(raw)) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Number.isFinite((parsed as CursorPayload).ts) &&
      typeof (parsed as CursorPayload).id === 'string'
    ) {
      return parsed as CursorPayload;
    }
    return null;
  } catch {
    return null;
  }
}

export const GET: RequestHandler = async ({ url, platform, request }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  // Throttle public reads to bound D1 cost under scraping/flood (in-process is enough here).
  const limited = coffeeRateLimited(request, 'explore');
  if (limited) return limited;

  const filterProcess = url.searchParams.get('process') || null;
  const filterOrigin = url.searchParams.get('origin') || null;
  const filterKind = url.searchParams.get('kind') || null;
  const filterQ = url.searchParams.get('q') || null;
  const cursorRaw = url.searchParams.get('cursor') || null;

  // Decode cursor → (ts, id) pair for the WHERE clause.
  let cursorTs: number | null = null;
  let cursorId: string | null = null;
  if (cursorRaw) {
    const decoded = decodeCursor(cursorRaw);
    if (!decoded) return json({ error: 'invalid-cursor' }, { status: 400, headers: cors });
    cursorTs = decoded.ts;
    cursorId = decoded.id;
  }

  // Build q-search pattern for instr() (case-insensitive substring match).
  const qLower = filterQ ? filterQ.toLowerCase() : null;

  const limit = EXPLORE_PAGE + 1; // fetch one extra to know if there's a next page

  // Single parameterised query: nullable params drive optional filters in one
  // statement so the fake-D1 can recognise it by the ORDER BY marker.
  const rows = (
    await db
      .prepare(
        `SELECT id, handle, kind, title, process, origin, payload, created_at, updated_at
         FROM coffee_shares
         WHERE status = 'visible'
           AND (?1 IS NULL OR process = ?1)
           AND (?2 IS NULL OR origin = ?2)
           AND (?3 IS NULL OR kind = ?3)
           AND (?4 IS NULL OR (
             instr(lower(title), ?4) > 0
             OR instr(lower(process), ?4) > 0
             OR instr(lower(origin), ?4) > 0
           ))
           AND (?5 IS NULL OR created_at < ?5 OR (created_at = ?5 AND id < ?6))
         ORDER BY created_at DESC, id DESC
         LIMIT ?7`,
      )
      .bind(filterProcess, filterOrigin, filterKind, qLower, cursorTs, cursorId, limit)
      .all()
  ).results as unknown as SharePublic[];

  const hasNext = rows.length === limit;
  const items = hasNext ? rows.slice(0, EXPLORE_PAGE) : rows;

  const nextCursor =
    hasNext && items.length > 0
      ? encodeCursor(items[items.length - 1].created_at, items[items.length - 1].id)
      : undefined;

  return json({ items, ...(nextCursor ? { nextCursor } : {}) }, { headers: cors });
};
