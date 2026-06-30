import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { REMIX_ENABLED } from '$server/flags';

export const load: PageServerLoad = async ({ params }) => {
  // Remix is disabled as a product feature. See $server/flags.
  if (!REMIX_ENABLED) {
    throw error(404, 'Not found');
  }
  throw redirect(303, `/ship?type=app&remix=${encodeURIComponent(params.slug)}`);
};
