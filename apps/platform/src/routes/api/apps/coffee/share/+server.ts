/**
 * POST /api/apps/coffee/share
 *   {anonKey, handle?, kind, clientId, title, process?, origin?, payload} → {ok, id}
 *   UPSERT on (anon_key, kind, client_id). Payload ≤ 8 KB. Rate-limited.
 *
 * DELETE /api/apps/coffee/share
 *   {anonKey, kind, clientId} → {ok}
 *   Author-only: only the anon_key that created the row can delete it.
 *
 * The (anon_key, kind, client_id) UNIQUE constraint is the same triple in
 * migration 0117, in the INSERT ON CONFLICT clause, and in the DELETE WHERE.
 * Keep them in sync — the mock cannot catch a mismatch.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  PAYLOAD_MAX_BYTES,
  coffeeRateLimited,
  coffeeRateLimitedDurable,
  cors,
  isValidAnonKey,
  isValidKind,
} from '$lib/server/coffee';
import { clientKey } from '$lib/server/wrapper/rate-limit';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await coffeeRateLimitedDurable(request, 'share', kv)
    : coffeeRateLimited(request, 'share');
  if (limited) return limited;

  let body: {
    anonKey?: unknown;
    handle?: unknown;
    kind?: unknown;
    clientId?: unknown;
    title?: unknown;
    process?: unknown;
    origin?: unknown;
    payload?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { anonKey, handle, kind, clientId, title, process: proc, origin, payload } = body;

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
  if (proc !== undefined && proc !== null && (typeof proc !== 'string' || proc.length > 100)) {
    return json({ error: 'invalid-process' }, { status: 400, headers: cors });
  }
  if (origin !== undefined && origin !== null && (typeof origin !== 'string' || origin.length > 100)) {
    return json({ error: 'invalid-origin' }, { status: 400, headers: cors });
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
      'SELECT id FROM coffee_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3',
    )
    .bind(anonKey, kind, clientId)
    .first<{ id: string }>();

  const id = existing?.id ?? crypto.randomUUID();

  // UPSERT: INSERT or UPDATE content fields. Status, report_count, created_at
  // are NOT touched on conflict — a moderated share keeps its status even if
  // the author re-shares with updated content.
  await db
    .prepare(
      `INSERT INTO coffee_shares
         (id, anon_key, handle, kind, client_id, title, process, origin, payload, status, report_count, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'visible', 0, ?10, ?11)
       ON CONFLICT(anon_key, kind, client_id) DO UPDATE SET
         handle    = excluded.handle,
         title     = excluded.title,
         process   = excluded.process,
         origin    = excluded.origin,
         payload   = excluded.payload,
         updated_at = excluded.updated_at`,
    )
    .bind(
      id,
      anonKey,
      typeof handle === 'string' ? handle : null,
      kind,
      clientId,
      title.trim(),
      typeof proc === 'string' ? proc : null,
      typeof origin === 'string' ? origin : null,
      payloadStr,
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
  // Use the durable limiter when KV is present, matching POST (in-process alone is
  // bypassable across isolates).
  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await coffeeRateLimitedDurable(request, 'share', kv)
    : coffeeRateLimited(request, 'share');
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
    .prepare('DELETE FROM coffee_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3')
    .bind(anonKey, kind, clientId)
    .run();

  return json({ ok: true }, { headers: cors });
};
