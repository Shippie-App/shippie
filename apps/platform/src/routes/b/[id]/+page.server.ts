import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { normalizeDropId } from '$server/drops/service';

/**
 * /b/[id] — the shared sealed-board page (MAIN domain, shippie.app).
 *
 * Board-ness is determined by JOINing `collections` on `drops.collection_id` and
 * checking `kind='board'` (the simplest correct approach — the collection row is
 * the single source of truth for kind). Returns only what a visitor needs: the
 * collection id, the group PUBLIC key (to seal new pins), the prompt, and the
 * expiry. The group PRIVATE key + read token live in the invite-link fragment,
 * never here. 404 for a non-board/missing drop; 410 when expired/deleted/
 * suspended.
 */
export const load: PageServerLoad = async ({ params, platform }) => {
  const env = platform?.env;
  if (!env?.DB) throw error(503, 'Platform bindings unavailable.');

  const id = normalizeDropId(params.id);
  if (!id) throw error(404, 'Not found');

  const row = await env.DB.prepare(
    `SELECT d.id AS id, d.state AS state, d.title AS title,
            d.collection_id AS collection_id, d.collector_public_key_b64 AS collector_public_key_b64,
            d.expires_at AS expires_at, c.kind AS kind
     FROM drops d
     LEFT JOIN collections c ON c.id = d.collection_id
     WHERE d.id = ? LIMIT 1`,
  )
    .bind(id)
    .first<{
      id: string;
      state: string;
      title: string | null;
      collection_id: string | null;
      collector_public_key_b64: string | null;
      expires_at: string;
      kind: string | null;
    }>();

  if (!row || !row.collection_id || !row.collector_public_key_b64 || row.kind !== 'board') {
    throw error(404, 'Not found');
  }
  if (row.state === 'deleted' || row.state === 'suspended') {
    throw error(410, 'This board is no longer available.');
  }
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
    throw error(410, 'This board has expired.');
  }

  return {
    dropId: row.id,
    collectionId: row.collection_id,
    publicKeyB64: row.collector_public_key_b64,
    prompt: row.title ?? 'Add to the board',
    expiresAt: row.expires_at,
  };
};
