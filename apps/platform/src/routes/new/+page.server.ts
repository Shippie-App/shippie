/**
 * Legacy alias: /new -> /ship.
 *
 * Old app deploy URLs are translated into the canonical Ship query language so
 * bookmarks, docs, and maker links keep working while the product has one
 * pre-launch surface.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  const next = new URLSearchParams();
  next.set('type', 'app');

  const updateSlug = url.searchParams.get('update') || url.searchParams.get('slug');
  const remixSlug = url.searchParams.get('remix');

  if (updateSlug) next.set('update', updateSlug);
  if (remixSlug) next.set('remix', remixSlug);

  const installationId = url.searchParams.get('installation_id');
  if (installationId) next.set('installation_id', installationId);

  throw redirect(308, `/ship?${next.toString()}`);
};
