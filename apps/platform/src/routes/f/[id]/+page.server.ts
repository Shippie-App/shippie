import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { normalizeDropId } from '$server/drops/service';
import { validateFields, type CollectField } from '$lib/drops/collect-fields';

/**
 * /f/[id] — the standalone sealed-feedback page (MAIN domain, shippie.app).
 *
 * Loads the collecting Drop's PUBLIC collector key + prompt so a visitor can
 * seal a response to the creator. Returns only what a respondent needs: the
 * collection id, the public key, the prompt, and the expiry. NEVER the read
 * token (respondents write only). 404 for a non-collecting/missing drop; 410
 * when the drop is expired/deleted/suspended.
 */
export const load: PageServerLoad = async ({ params, platform }) => {
  const env = platform?.env;
  if (!env?.DB) throw error(503, 'Platform bindings unavailable.');

  const id = normalizeDropId(params.id);
  if (!id) throw error(404, 'Not found');

  const row = await env.DB.prepare(
    `SELECT id, state, title, collection_id, collector_public_key_b64, expires_at
     FROM drops WHERE id = ? LIMIT 1`,
  )
    .bind(id)
    .first<{
      id: string;
      state: string;
      title: string | null;
      collection_id: string | null;
      collector_public_key_b64: string | null;
      expires_at: string;
    }>();

  if (!row || !row.collection_id || !row.collector_public_key_b64) {
    throw error(404, 'Not found');
  }
  if (row.state === 'deleted' || row.state === 'suspended') {
    throw error(410, 'This link is no longer collecting responses.');
  }
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
    throw error(410, 'This link has expired.');
  }

  // The creator's prompt + structured-reply schema live on the collection.
  const collectionRow = await env.DB.prepare(
    `SELECT prompt, fields FROM collections WHERE id = ? LIMIT 1`,
  )
    .bind(row.collection_id)
    .first<{ prompt: string | null; fields: string | null }>();

  // Re-validate the stored fields SERVER-SIDE: the JSON was written by an
  // attacker-controllable create POST, so we never trust it on render. A bad
  // parse → null (free-text path), never a crash.
  let fields: CollectField[] | null = null;
  if (collectionRow?.fields) {
    try {
      const cleaned = validateFields(JSON.parse(collectionRow.fields));
      fields = cleaned.length > 0 ? cleaned : null;
    } catch {
      fields = null;
    }
  }

  return {
    dropId: row.id,
    collectionId: row.collection_id,
    publicKeyB64: row.collector_public_key_b64,
    prompt: collectionRow?.prompt ?? row.title ?? 'Send a response',
    fields,
    expiresAt: row.expires_at,
  };
};
