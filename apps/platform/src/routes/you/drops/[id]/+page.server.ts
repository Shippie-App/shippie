import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { normalizeDropId } from '$server/drops/service';
import { validateFields, type CollectField } from '$lib/drops/collect-fields';

/**
 * /you/drops/[id] — the creator's PRIVATE feedback-read page (MAIN domain).
 *
 * This is the destination of `buildReadLink()` — the "save your key" artefact a
 * creator keeps to read the sealed feedback collected on a feedback-mode Drop.
 * The read token + private key ride in the URL #fragment (read client-side in
 * +page.svelte); the loader only ever sees / returns SERVER-VISIBLE metadata:
 * the drop id, its collection id, the prompt, the expiry, and a submission
 * COUNT. It NEVER touches the fragment, a key, a read token, or any plaintext.
 *
 * Feedback-ness is the collection's `kind='feedback'` (mirrors the /b/[id]
 * board page, which gates on kind='board'). 404 for a non-feedback / missing /
 * non-collecting drop; 410 when expired / deleted / suspended.
 */
export const load: PageServerLoad = async ({ params, platform }) => {
  const env = platform?.env;
  if (!env?.DB) throw error(503, 'Platform bindings unavailable.');

  const id = normalizeDropId(params.id);
  if (!id) throw error(404, 'Not found');

  const row = await env.DB.prepare(
    `SELECT d.id AS id, d.state AS state, d.title AS title,
            d.collection_id AS collection_id, d.expires_at AS expires_at,
            c.kind AS kind, c.prompt AS prompt, c.fields AS fields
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
      expires_at: string;
      kind: string | null;
      prompt: string | null;
      fields: string | null;
    }>();

  if (!row || !row.collection_id || row.kind !== 'feedback') {
    throw error(404, 'Not found');
  }
  if (row.state === 'deleted' || row.state === 'suspended') {
    throw error(410, 'This drop is no longer available.');
  }
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
    throw error(410, 'This drop has expired.');
  }

  // Submission COUNT only — never the encrypted blobs (those decrypt client-side
  // from the #fragment key). This keeps the page zero-knowledge end to end.
  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM collection_submissions WHERE collection_id = ?`,
  )
    .bind(row.collection_id)
    .first<{ c: number }>();

  // The structured-reply schema (if any) so the read panel can pair each sealed
  // value with its creator-authored label. Re-validated server-side — the stored
  // JSON came from a create POST we don't trust on render. Bad JSON → null.
  let fields: CollectField[] | null = null;
  if (row.fields) {
    try {
      const cleaned = validateFields(JSON.parse(row.fields));
      fields = cleaned.length > 0 ? cleaned : null;
    } catch {
      fields = null;
    }
  }

  return {
    drop: {
      id: row.id,
      collectionId: row.collection_id,
      collectMode: 'feedback' as const,
      prompt: row.prompt ?? row.title ?? 'Your responses',
      fields,
      expiresAt: row.expires_at,
      responseCount: Number(countRow?.c ?? 0),
    },
  };
};
