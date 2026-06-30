import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clientIp, hashIp, normalizeDropId } from '$server/drops/service';
import { checkCollectionRateLimit, submitToCollection } from '$server/collections/service';

/**
 * POST /b/[id]/pin — add a sealed pin to a shared board.
 *
 * The contributor never supplies a collection id. We resolve the bound BOARD
 * collection from the DROP id (joining `collections` to confirm `kind='board'`,
 * so neither an arbitrary collection nor a feedback drop's collection can be
 * targeted), then store the opaque ciphertext blob. submitToCollection's
 * statuses pass straight through: 201 stored, 410 closed/expired, 413 too large,
 * 429 rate-limited. Same security property as /f/[id]/respond.
 */
export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(503, 'Platform bindings unavailable.');

  const id = normalizeDropId(event.params.id);
  if (!id) throw error(404, 'Not found');

  const blob = await readBlob(event.request);
  if (blob === undefined) return json({ error: 'invalid_blob' }, { status: 400 });

  const row = await env.DB.prepare(
    `SELECT d.collection_id AS collection_id, d.state AS state, c.kind AS kind
     FROM drops d
     LEFT JOIN collections c ON c.id = d.collection_id
     WHERE d.id = ? LIMIT 1`,
  )
    .bind(id)
    .first<{ collection_id: string | null; state: string; kind: string | null }>();
  if (!row || !row.collection_id || row.kind !== 'board') throw error(404, 'Not found');
  if (row.state === 'deleted') {
    return json({ error: 'window_closed' }, { status: 410 });
  }
  if (row.state === 'suspended') {
    // Suspended → 451 (convention shared with submitToCollection's suspended
    // collection branch); deleted/expired stay 410.
    return json({ error: 'suspended' }, { status: 451 });
  }

  const ipHash = await hashIp(clientIp(event.request));

  const rate = await checkCollectionRateLimit({ db: env.DB, ipHash });
  if (!rate.ok) {
    return json({ error: 'rate_limited', reason: rate.reason }, { status: 429 });
  }

  const result = await submitToCollection({
    db: env.DB,
    id: row.collection_id,
    blob,
    ipHash,
  });
  if (!result.ok) {
    return json({ error: result.error, reason: result.reason }, { status: result.status });
  }
  return json({ ok: true, receipt_id: result.receiptId }, { status: 201 });
};

/** Read the opaque blob from a raw body or a `{ blob }` JSON envelope. */
async function readBlob(request: Request): Promise<string | undefined> {
  const contentType = request.headers.get('content-type') ?? '';
  const raw = await request.text().catch(() => null);
  if (raw == null || raw.length === 0) return undefined;
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && 'blob' in parsed) {
        const value = (parsed as { blob: unknown }).blob;
        return typeof value === 'string' ? value : undefined;
      }
    } catch {
      return undefined;
    }
    return raw;
  }
  return raw;
}
