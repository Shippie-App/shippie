/**
 * POST /api/apps/palate/share
 *   {anonKey, handle?, kind, clientId, title, payload, tags?, servings?} → {ok, id}
 *   UPSERT on (anon_key, kind, client_id). Payload ≤ 16 KB. Rate-limited.
 *
 * DELETE /api/apps/palate/share
 *   {anonKey, kind, clientId} → {ok}
 *   Author-only: only the anon_key that created the row can delete it.
 *
 * The (anon_key, kind, client_id) UNIQUE constraint is the same triple in
 * migration 0118, in the INSERT ON CONFLICT clause, and in the DELETE WHERE.
 * Keep them in sync — the mock cannot catch a mismatch. Mirrors the coffee
 * share contract; the only shape difference is recipe fields (payload JSON,
 * tags, servings) and the preserved import_count on conflict.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  PAYLOAD_MAX_BYTES,
  TAGS_MAX_LENGTH,
  cors,
  isValidAnonKey,
  isValidKind,
  palateRateLimited,
  palateRateLimitedDurable,
} from '$lib/server/palate';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await palateRateLimitedDurable(request, 'share', kv)
    : palateRateLimited(request, 'share');
  if (limited) return limited;

  let body: {
    anonKey?: unknown;
    handle?: unknown;
    kind?: unknown;
    clientId?: unknown;
    title?: unknown;
    payload?: unknown;
    tags?: unknown;
    servings?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { anonKey, handle, kind, clientId, title, payload, tags, servings } = body;

  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (!isValidKind(kind)) {
    return json({ error: 'invalid-kind' }, { status: 400, headers: cors });
  }
  if (typeof clientId !== 'string' || clientId.length === 0 || clientId.length > 64) {
    return json({ error: 'invalid-client-id' }, { status: 400, headers: cors });
  }
  if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
    return json({ error: 'invalid-title' }, { status: 400, headers: cors });
  }
  if (handle !== undefined && handle !== null && (typeof handle !== 'string' || handle.length > 50)) {
    return json({ error: 'invalid-handle' }, { status: 400, headers: cors });
  }

  // Tags: accept a string (already serialised) or an array of strings; store a
  // normalised comma-joined string used for substring filtering in /explore.
  let tagsStr: string | null = null;
  if (tags !== undefined && tags !== null) {
    if (typeof tags === 'string') {
      tagsStr = tags;
    } else if (Array.isArray(tags) && tags.every((t) => typeof t === 'string')) {
      tagsStr = (tags as string[]).join(',');
    } else {
      return json({ error: 'invalid-tags' }, { status: 400, headers: cors });
    }
    if (tagsStr.length > TAGS_MAX_LENGTH) {
      return json({ error: 'invalid-tags' }, { status: 400, headers: cors });
    }
  }

  // Servings: optional positive-ish integer.
  let servingsVal: number | null = null;
  if (servings !== undefined && servings !== null) {
    if (typeof servings !== 'number' || !Number.isInteger(servings) || servings < 0 || servings > 1000) {
      return json({ error: 'invalid-servings' }, { status: 400, headers: cors });
    }
    servingsVal = servings;
  }

  // Payload must be a serialised JSON object (already validated by the client,
  // but we re-check on the server so the DB never holds corrupt JSON).
  let payloadStr: string;
  if (typeof payload === 'string') {
    payloadStr = payload;
  } else if (payload !== null && typeof payload === 'object') {
    payloadStr = JSON.stringify(payload);
  } else {
    return json({ error: 'invalid-payload' }, { status: 400, headers: cors });
  }
  const payloadBytes = new TextEncoder().encode(payloadStr).length;
  if (payloadBytes > PAYLOAD_MAX_BYTES) {
    return json(
      { error: 'payload-too-large', maxBytes: PAYLOAD_MAX_BYTES },
      { status: 400, headers: cors },
    );
  }

  const now = Date.now();

  // Look up any existing row for this (anon_key, kind, client_id) to recover
  // the stable id. On first share a fresh UUID is minted; on re-share the same
  // id is returned so the client can observe the row is updated, not created.
  const existing = await db
    .prepare(
      'SELECT id FROM palate_recipe_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3',
    )
    .bind(anonKey, kind, clientId)
    .first<{ id: string }>();

  const id = existing?.id ?? crypto.randomUUID();

  // UPSERT: INSERT or UPDATE content fields. Status, report_count, import_count
  // and created_at are NOT touched on conflict — a moderated share keeps its
  // status, and a re-share never resets the import tally.
  await db
    .prepare(
      `INSERT INTO palate_recipe_shares
         (id, anon_key, handle, kind, client_id, title, payload, tags, servings, status, report_count, import_count, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'visible', 0, 0, ?10, ?11)
       ON CONFLICT(anon_key, kind, client_id) DO UPDATE SET
         handle    = excluded.handle,
         title     = excluded.title,
         payload   = excluded.payload,
         tags      = excluded.tags,
         servings  = excluded.servings,
         updated_at = excluded.updated_at`,
    )
    .bind(
      id,
      anonKey,
      typeof handle === 'string' ? handle : null,
      kind,
      clientId,
      title.trim(),
      payloadStr,
      tagsStr,
      servingsVal,
      now,
      now,
    )
    .run();

  return json({ ok: true, id }, { headers: cors });
};

export const DELETE: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  // Rate-limit deletes on the same bucket as shares to prevent harassing churns.
  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await palateRateLimitedDurable(request, 'share', kv)
    : palateRateLimited(request, 'share');
  if (limited) return limited;

  let body: { anonKey?: unknown; kind?: unknown; clientId?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { anonKey, kind, clientId } = body;
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (!isValidKind(kind)) {
    return json({ error: 'invalid-kind' }, { status: 400, headers: cors });
  }
  if (typeof clientId !== 'string' || clientId.length === 0 || clientId.length > 64) {
    return json({ error: 'invalid-client-id' }, { status: 400, headers: cors });
  }

  // Author-only: WHERE anon_key = ? enforces ownership without a separate lookup.
  // The UNIQUE(anon_key, kind, client_id) tuple means this matches at most one row.
  await db
    .prepare('DELETE FROM palate_recipe_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3')
    .bind(anonKey, kind, clientId)
    .run();

  return json({ ok: true }, { headers: cors });
};
