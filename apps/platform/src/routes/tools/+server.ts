/**
 * Legacy redirect: the app catalogue was renamed from `/tools` to `/apps/browse`.
 * Preserve query strings (e.g. `?q=coffee&kind=local`) so deep links keep state.
 */
import type { RequestHandler } from './$types';
import { redirectRetiredRoute } from '$lib/server/launch-redirects';

export const GET: RequestHandler = ({ url }) => {
  redirectRetiredRoute(url, '/tools');
  return new Response(null, { status: 301, headers: { location: '/apps/browse' } });
};
