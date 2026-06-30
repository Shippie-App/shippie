/**
 * /admin/reports — RETIRED. The app-reports queue + actions moved into the
 * unified moderation inbox (WS-F). Kept as a 308 permanent redirect so deep
 * links and bookmarks land on the right tab.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';

export const load: PageServerLoad = async (event) => {
  await requireAdmin(event);
  const q = event.url.searchParams;
  const carry = new URLSearchParams({ tab: 'app-reports' });
  // Preserve any status/search the caller deep-linked with.
  if (q.get('status')) carry.set('status', q.get('status') as string);
  if (q.get('q')) carry.set('q', q.get('q') as string);
  throw redirect(308, `/admin/moderation?${carry.toString()}`);
};
