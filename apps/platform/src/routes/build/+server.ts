import type { RequestHandler } from './$types';
import { redirectRetiredRoute } from '$lib/server/launch-redirects';

export const GET: RequestHandler = ({ url }) => {
  // redirectRetiredRoute throws a redirect to the live target (see RETIRED_PUBLIC_ROUTES).
  redirectRetiredRoute(url, '/build');
  // Unreachable fallback to satisfy the RequestHandler return type.
  return new Response(null, { status: 404 });
};
