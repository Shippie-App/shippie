/**
 * GET  /api/cannon/handle?handle=Name            -> { available } (is the name free?)
 * GET  /api/cannon/handle?anonKey=…              -> { handle }    (this key's claimed name, or null)
 * POST /api/cannon/handle {anonKey, handle}      -> { handle }    (claim/change), 409 if taken
 *
 * Lets a fan pick and keep a North Bank name. Identity stays the app-issued
 * anonKey; this just records which name that key owns. Uniqueness is enforced
 * case-insensitively by the UNIQUE index on handle_lower (migration 0071).
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  cannonRateLimited,
  cannonRateLimitedDurable,
  cors,
  isAllowedHandle,
  isValidAnonKey,
  isValidHandle,
  normalizeHandle,
} from '$lib/server/cannon';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const GET: RequestHandler = async ({ url, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ available: true, handle: null }, { headers: cors });

  const anonKey = url.searchParams.get('anonKey');
  const rawHandle = url.searchParams.get('handle');

  // Availability check for a candidate name.
  if (rawHandle != null) {
    if (!isAllowedHandle(rawHandle)) {
      return json({ available: false, reason: 'invalid' }, { headers: cors });
    }
    const lower = normalizeHandle(rawHandle).toLowerCase();
    const taken = await db
      .prepare('SELECT anon_key FROM cannon_handles WHERE handle_lower = ?1 LIMIT 1')
      .bind(lower)
      .first<{ anon_key: string }>();
    // Free, or already held by the asker (re-confirming their own name).
    const available = !taken || taken.anon_key === anonKey;
    return json({ available }, { headers: cors });
  }

  // Look up the name this key has claimed.
  if (isValidAnonKey(anonKey)) {
    const row = await db
      .prepare('SELECT handle FROM cannon_handles WHERE anon_key = ?1 LIMIT 1')
      .bind(anonKey)
      .first<{ handle: string }>();
    return json({ handle: row?.handle ?? null }, { headers: cors });
  }

  return json({ handle: null }, { headers: cors });
};

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await cannonRateLimitedDurable(request, 'handle', kv)
    : cannonRateLimited(request, 'handle');
  if (limited) return limited;

  let body: { anonKey?: unknown; handle?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { anonKey, handle } = body;
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (!isAllowedHandle(handle)) {
    return json({ error: 'invalid-handle' }, { status: 400, headers: cors });
  }

  // Store the pool handle verbatim; normalize only custom names.
  const clean = isValidHandle(handle) ? handle : normalizeHandle(handle);
  const lower = clean.toLowerCase();
  const now = Date.now();

  // Reject if another key already holds this name.
  const taken = await db
    .prepare('SELECT anon_key FROM cannon_handles WHERE handle_lower = ?1 LIMIT 1')
    .bind(lower)
    .first<{ anon_key: string }>();
  if (taken && taken.anon_key !== anonKey) {
    return json({ error: 'taken' }, { status: 409, headers: cors });
  }

  // Upsert on the key; the UNIQUE index on handle_lower is the hard backstop
  // against a race between the check above and this write.
  try {
    await db
      .prepare(
        `INSERT INTO cannon_handles (anon_key, handle, handle_lower, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT(anon_key) DO UPDATE SET handle = ?2, handle_lower = ?3, updated_at = ?4`,
      )
      .bind(anonKey, clean, lower, now)
      .run();
  } catch {
    // UNIQUE(handle_lower) tripped by a concurrent claim.
    return json({ error: 'taken' }, { status: 409, headers: cors });
  }

  return json({ handle: clean }, { headers: cors });
};
