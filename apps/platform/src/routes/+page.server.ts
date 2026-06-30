/**
 * Apps is the front door. Root always lands there; browse lives at
 * /apps/browse, while /dock remains a compatibility alias.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  redirect(307, `/apps${url.search ?? ''}`);
};
