/**
 * POST /api/cards — mint a live card from a template + fields.
 *
 * The ONE entry point a UI form AND a future MCP tool both call. Owner is
 * resolved via the unified resolver (web session OR `Authorization: Bearer
 * <api_token>`), so an agent acting AS the owner can mint cards headlessly.
 *
 * Request (application/json):
 *   {
 *     "templateSlug": string,                 // required — a published template
 *     "fields": Record<string, unknown>,      // required — {{TOKEN}} fill values
 *     "readers"?: Array<{ name?: string; publicKey?: string }>,
 *     "ttlHours"?: number                       // card lifetime (clamped server-side)
 *   }
 *
 * Response 201 (application/json):
 *   {
 *     "success": true,
 *     "invite_url": string,            // public, shareable card URL
 *     "host_dashboard_url": string,    // invite_url + #collection&read fragment
 *     "reader_links": Array<{ name: string | null; fingerprint: string }>,
 *     "collection_id": string | null,
 *     "drop_id": string,
 *     "key_fingerprint": string | null
 *   }
 *
 * Errors: 401 (no/invalid auth), 400 (bad payload), 404 (no template),
 * 409 (template not published), 4xx/5xx passthrough from createArtefact.
 *
 * MCP tool-shape (a future `shippie_create_card` tool wraps this 1:1):
 *
 *   shippie_create_card({
 *     template_slug: string,
 *     fields: Record<string, string>,
 *     readers?: { name?: string; public_key?: string }[],
 *     ttl_hours?: number,
 *   }) -> {
 *     invite_url: string,
 *     host_dashboard_url: string,
 *     reader_links: { name: string | null; fingerprint: string }[],
 *     collection_id: string | null,
 *     drop_id: string,
 *   }
 *
 * The MCP server authenticates AS the owner with an api_token bearer; this
 * route is the transport, createArtefact is the logic. No MCP code lives here.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveOwner } from '$server/auth/api-token';
import { createArtefact } from '$server/cards/create-artefact';

interface CardRequestBody {
  templateSlug?: unknown;
  fields?: unknown;
  readers?: unknown;
  ttlHours?: unknown;
}

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB || !env?.APPS) throw error(500, 'platform bindings unavailable');

  const owner = await resolveOwner(event).catch(() => null);
  if (!owner) {
    return json({ error: 'unauthorized', reason: 'A session or Bearer api_token is required.' }, { status: 401 });
  }

  let body: CardRequestBody;
  try {
    body = (await event.request.json()) as CardRequestBody;
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 });
  }

  const templateSlug = typeof body.templateSlug === 'string' ? body.templateSlug.trim() : '';
  if (!templateSlug) {
    return json({ error: 'invalid_request', reason: 'templateSlug is required.' }, { status: 400 });
  }
  const fields = isPlainObject(body.fields) ? (body.fields as Record<string, unknown>) : {};
  const readers = parseReaders(body.readers);
  const ttlHours = typeof body.ttlHours === 'number' && Number.isFinite(body.ttlHours) ? body.ttlHours : undefined;

  const result = await createArtefact({
    db: env.DB,
    r2: env.APPS,
    kv: env.CACHE,
    ownerUserId: owner.ownerUserId,
    templateSlug,
    fields,
    readers,
    ttlHours,
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
  });

  if (!result.ok) {
    return json({ error: result.error, reason: result.reason }, { status: result.status });
  }

  return json(
    {
      success: true,
      invite_url: result.inviteUrl,
      host_dashboard_url: result.hostDashboardUrl,
      reader_links: result.readerLinks,
      collection_id: result.collectionId,
      drop_id: result.dropId,
      key_fingerprint: result.keyFingerprint,
    },
    { status: 201 },
  );
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseReaders(value: unknown): { name?: string | null; publicKey?: string | null }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => isPlainObject(r))
    // Cap reader count — createArtefact runs a SubtleCrypto digest per reader in
    // a sequential loop, so an unbounded array is a CPU/memory DoS per request.
    .slice(0, 100)
    .map((r) => ({
      name: typeof r.name === 'string' ? r.name : null,
      // Accept both camelCase (UI) and snake_case (MCP) key fields.
      publicKey:
        typeof r.publicKey === 'string'
          ? r.publicKey
          : typeof r.public_key === 'string'
            ? (r.public_key as string)
            : null,
    }));
}
