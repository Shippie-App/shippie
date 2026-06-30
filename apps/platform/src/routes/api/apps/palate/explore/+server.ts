/**
 * GET /api/apps/palate/explore?sort=newest|imported&tag=&q=&cursor=
 *   → { items: RecipeSharePublic[], nextCursor?: string }
 *
 * Returns visible recipe shares only, paginated with an opaque, SORT-AWARE
 * cursor. The sort column is part of the cursor payload, so a client switching
 * `sort` mid-pagination can't reinterpret an `import_count` value as a
 * `created_at`:
 *   - sort=newest   → ORDER BY created_at DESC, id DESC   (cursor compares created_at)
 *   - sort=imported → ORDER BY import_count DESC, id DESC (cursor compares import_count)
 *
 * The (sortValue, id) pair breaks ties deterministically — import_count ties
 * heavily at 0, so the id tiebreaker is load-bearing. Hidden and removed shares
 * are never returned regardless of filters.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  EXPLORE_PAGE,
  PALATE_EXPLORE_SORTS,
  cors,
  palateRateLimited,
  type PalateExploreSort,
} from '$lib/server/palate';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export interface RecipeSharePublic {
  id: string;
  handle: string | null;
  kind: string;
  title: string;
  payload: string;
  tags: string | null;
  servings: number | null;
  import_count: number;
  created_at: number;
  updated_at: number;
}

interface CursorPayload {
  sort: PalateExploreSort;
  v: number;
  id: string;
}

function encodeCursor(sort: PalateExploreSort, v: number, id: string): string {
  return btoa(JSON.stringify({ sort, v, id } satisfies CursorPayload));
}

function decodeCursor(raw: string): CursorPayload | null {
  try {
    const parsed = JSON.parse(atob(raw)) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      PALATE_EXPLORE_SORTS.has((parsed as CursorPayload).sort) &&
      Number.isFinite((parsed as CursorPayload).v) &&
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

  // Throttle public reads to bound D1 cost under scraping/flood.
  const limited = palateRateLimited(request, 'explore');
  if (limited) return limited;

  const rawSort = url.searchParams.get('sort');
  const querySort: PalateExploreSort = rawSort === 'imported' ? 'imported' : 'newest';
  const filterTag = url.searchParams.get('tag');
  const filterQ = url.searchParams.get('q') || null;
  const cursorRaw = url.searchParams.get('cursor') || null;

  // Decode cursor → (sort, v, id). The cursor's own sort wins so pagination
  // stays consistent even if the query param disagrees with the in-flight page.
  let cursorVal: number | null = null;
  let cursorId: string | null = null;
  let sort: PalateExploreSort = querySort;
  if (cursorRaw) {
    const decoded = decodeCursor(cursorRaw);
    if (!decoded) return json({ error: 'invalid-cursor' }, { status: 400, headers: cors });
    sort = decoded.sort;
    cursorVal = decoded.v;
    cursorId = decoded.id;
  }

  const sortCol = sort === 'imported' ? 'import_count' : 'created_at';
  const tagLower = filterTag ? filterTag.toLowerCase() : null;
  const qLower = filterQ ? filterQ.toLowerCase() : null;

  const limit = EXPLORE_PAGE + 1; // fetch one extra to know if there's a next page

  // Single parameterised query; the sort column is interpolated (validated to
  // one of two literals above, never user text) so the fake-D1 can recognise it
  // by the ORDER BY marker.
  const rows = (
    await db
      .prepare(
        `SELECT id, handle, kind, title, payload, tags, servings, import_count, created_at, updated_at
         FROM palate_recipe_shares
         WHERE status = 'visible'
           AND (?1 IS NULL OR instr(lower(tags), ?1) > 0)
           AND (?2 IS NULL OR (
             instr(lower(title), ?2) > 0
             OR instr(lower(tags), ?2) > 0
           ))
           AND (?3 IS NULL OR ${sortCol} < ?3 OR (${sortCol} = ?3 AND id < ?4))
         ORDER BY ${sortCol} DESC, id DESC
         LIMIT ?5`,
      )
      .bind(tagLower, qLower, cursorVal, cursorId, limit)
      .all()
  ).results as unknown as RecipeSharePublic[];

  const hasNext = rows.length === limit;
  const items = hasNext ? rows.slice(0, EXPLORE_PAGE) : rows;

  const nextCursor =
    hasNext && items.length > 0
      ? encodeCursor(
          sort,
          sort === 'imported'
            ? items[items.length - 1].import_count
            : items[items.length - 1].created_at,
          items[items.length - 1].id,
        )
      : undefined;

  return json({ items, ...(nextCursor ? { nextCursor } : {}) }, { headers: cors });
};
