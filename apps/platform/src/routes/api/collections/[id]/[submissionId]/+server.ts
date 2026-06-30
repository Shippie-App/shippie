import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { purgeSubmission } from '$server/collections/service';

const READ_TOKEN_HEADER = 'x-collection-read-token';

/**
 * DELETE /api/collections/[id]/[submissionId] — collector moderation. Removes a
 * single submission (the abuse escape hatch). Requires the read token or the
 * owner session.
 */
export const DELETE: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const readToken = event.request.headers.get(READ_TOKEN_HEADER);
  const ownerUserId = event.locals.user?.id ?? null;

  const result = await purgeSubmission({
    db: env.DB,
    id: event.params.id,
    submissionId: event.params.submissionId,
    readToken,
    ownerUserId,
  });
  if (!result.ok) {
    return json({ error: result.error }, { status: result.status });
  }
  return json({ ok: true }, { status: 200 });
};
