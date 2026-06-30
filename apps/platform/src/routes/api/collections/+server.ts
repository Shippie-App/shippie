import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createCollection } from '$server/collections/service';

/**
 * POST /api/collections — create a write-only collection (authed owner).
 * Returns the collection id + a one-time read token (the hash is stored).
 */
export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const ownerUserId = event.locals.user?.id ?? null;
  if (!ownerUserId) return json({ error: 'unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await event.request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 });
  }

  const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
  if (!kind) return json({ error: 'invalid_kind', reason: 'A collection kind is required.' }, { status: 400 });

  const result = await createCollection({
    db: env.DB,
    ownerUserId,
    kind,
    opensAt: asString(body.opens_at ?? body.opensAt),
    closesAt: asString(body.closes_at ?? body.closesAt),
    expiresAt: asString(body.expires_at ?? body.expiresAt),
    maxPerSubmitter: asNumber(body.max_per_submitter ?? body.maxPerSubmitter),
    maxTotal: asNumber(body.max_total ?? body.maxTotal),
  });

  return json(
    {
      id: result.id,
      read_token: result.readToken,
      expires_at: result.expiresAt,
    },
    { status: 201 },
  );
};

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}
