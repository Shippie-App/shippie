/**
 * POST /api/apps/[slug]/icon
 *
 * Upload an icon image for the app. Accepts PNG, JPEG, or WebP up to
 * 1 MiB. Stores the file in R2 under `app-icons/<appId>/icon.<ext>`
 * and writes the same-origin URL back to `apps.icon_url`.
 *
 * SVG is intentionally excluded: an SVG with inline script executes on
 * direct navigation to the R2 URL. Icons are rendered via <img> so
 * there is no execution risk at render time, but blocking SVG uploads
 * prevents storing scriptable resources in R2 at all.
 */
import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { resolveRequestUserId } from '$server/auth/resolve-user';
import { getDrizzleClient, schema } from '$server/db/client';
import { ingestedIconKey, ingestedIconPath } from '$server/icons/ingest';

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'bindings unavailable');

  const who = await resolveRequestUserId(event);
  if (!who) return json({ error: 'unauthenticated' }, { status: 401 });

  const slug = event.params.slug;
  const db = getDrizzleClient(env.DB);

  const [app] = await db
    .select({ id: schema.apps.id, makerId: schema.apps.makerId })
    .from(schema.apps)
    .where(eq(schema.apps.slug, slug))
    .limit(1);

  if (!app) return json({ error: 'not_found' }, { status: 404 });
  if (app.makerId !== who.userId) return json({ error: 'forbidden' }, { status: 403 });

  // Remixes keep their forked icon — same lock as PATCH /identity.
  const [lineage] = await db
    .select({ parentAppId: schema.appLineage.parentAppId })
    .from(schema.appLineage)
    .where(eq(schema.appLineage.appId, app.id))
    .limit(1);
  if (lineage?.parentAppId) {
    return json({ error: 'remix_identity_locked' }, { status: 403 });
  }

  const form = await event.request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return json({ error: 'no_file' }, { status: 400 });
  if (!ALLOWED.has(file.type)) return json({ error: 'invalid_type' }, { status: 400 });

  const bytes = await file.arrayBuffer();
  if (bytes.byteLength > 1048576) return json({ error: 'too_large' }, { status: 400 });

  const r2 = env.APPS;
  if (!r2) throw error(500, 'R2 unavailable');

  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.replace('image/', '');
  const key = ingestedIconKey(app.id, ext);

  await r2.put(key, bytes, {
    httpMetadata: { contentType: file.type, cacheControl: 'public, max-age=31536000, immutable' },
  });

  const iconUrl = ingestedIconPath(app.id, ext);
  await db.update(schema.apps).set({ iconUrl }).where(eq(schema.apps.id, app.id));

  return json({ iconUrl });
};
