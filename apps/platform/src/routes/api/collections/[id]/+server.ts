import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
  checkCollectionRateLimit,
  clientIp,
  closeCollection,
  hashIp,
  readCollection,
  submitToCollection,
} from '$server/collections/service';

const READ_TOKEN_HEADER = 'x-collection-read-token';

/**
 * POST /api/collections/[id] — write-only submit (anonymous allowed,
 * rate-limited by ip-hash like Drops). Never returns other submissions.
 */
export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const blob = await readBlob(event.request);
  if (blob === undefined) return json({ error: 'invalid_blob' }, { status: 400 });

  const ipHash = await hashIp(clientIp(event.request));

  const rate = await checkCollectionRateLimit({ db: env.DB, ipHash });
  if (!rate.ok) {
    return json({ error: 'rate_limited', reason: rate.reason }, { status: 429 });
  }

  const result = await submitToCollection({
    db: env.DB,
    id: event.params.id,
    blob,
    ipHash,
  });
  if (!result.ok) {
    return json({ error: result.error, reason: result.reason }, { status: result.status });
  }
  return json({ ok: true, receipt_id: result.receiptId }, { status: 201 });
};

/**
 * GET /api/collections/[id] — collector-only read (header
 * `x-collection-read-token` or owner session). Returns every submission.
 */
export const GET: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const readToken = event.request.headers.get(READ_TOKEN_HEADER);
  const ownerUserId = event.locals.user?.id ?? null;

  const result = await readCollection({
    db: env.DB,
    id: event.params.id,
    readToken,
    ownerUserId,
  });
  if (!result.ok) {
    return json({ error: result.error }, { status: result.status });
  }
  return json({ submissions: result.submissions }, { status: 200 });
};

/**
 * DELETE /api/collections/[id] — collector closes the whole collection (the
 * board "close" action). Read token (`x-collection-read-token`) or owner
 * session. Closing keeps ciphertext readable by the collector but rejects new
 * writes. Statuses pass straight through (200 closed, 401 no auth, 403 wrong).
 */
export const DELETE: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const readToken = event.request.headers.get(READ_TOKEN_HEADER);
  const ownerUserId = event.locals.user?.id ?? null;

  const result = await closeCollection({
    db: env.DB,
    kv: env.CACHE,
    id: event.params.id,
    readToken,
    ownerUserId,
  });
  if (!result.ok) {
    return json({ error: result.error }, { status: result.status });
  }
  return json({ ok: true }, { status: 200 });
};

/**
 * Read the submission blob. Accepts a raw text/JSON body (the opaque blob) or a
 * JSON envelope `{ blob: "…" }`. Returns `undefined` on a malformed request.
 */
async function readBlob(request: Request): Promise<string | undefined> {
  const contentType = request.headers.get('content-type') ?? '';
  const raw = await request.text().catch(() => null);
  if (raw == null) return undefined;
  if (raw.length === 0) return undefined;

  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && 'blob' in parsed) {
        const blob = (parsed as { blob: unknown }).blob;
        return typeof blob === 'string' ? blob : undefined;
      }
    } catch {
      return undefined;
    }
    // JSON body without a `blob` field: store the whole text as the opaque blob.
    return raw;
  }
  return raw;
}
