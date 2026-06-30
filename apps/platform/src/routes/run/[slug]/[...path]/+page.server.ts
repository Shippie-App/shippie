import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
  canonicalShowcaseTarget,
  isFirstPartyShowcase,
} from '$lib/showcase-slugs';
import { getDrizzleClient } from '$server/db/client';
import { resolveSlugAlias } from '$server/slug-aliases';

export const load: PageServerLoad = async ({ platform, params, url }) => {
  const canonical = canonicalShowcaseTarget(params.slug);
  if (canonical.slug !== params.slug) {
    throw redirect(302, publicDeepPath(canonical.slug, params.path, url.search, canonical.searchParams));
  }

  if (platform?.env.DB && !isFirstPartyShowcase(canonical.slug)) {
    const aliasTarget = await resolveSlugAlias(getDrizzleClient(platform.env.DB), canonical.slug);
    if (aliasTarget && aliasTarget !== canonical.slug) {
      throw redirect(302, publicDeepPath(aliasTarget, params.path, url.search));
    }
  }

  throw redirect(302, publicDeepPath(canonical.slug, params.path, url.search));
};

function publicDeepPath(
  slug: string,
  path: string | undefined,
  existingSearch = '',
  injectedSearchParams: Record<string, string> = {},
): string {
  const search = new URLSearchParams(existingSearch);
  for (const [key, value] of Object.entries(injectedSearchParams)) {
    search.set(key, value);
  }
  const query = search.toString();
  const suffix = path ? `/${path.split('/').map(encodeURIComponent).join('/')}` : '';
  return `/${encodeURIComponent(slug)}${suffix}${query ? `?${query}` : ''}`;
}
