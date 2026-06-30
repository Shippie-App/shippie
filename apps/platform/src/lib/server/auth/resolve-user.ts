/**
 * Unified user resolution for /api/deploy/* routes.
 *
 * Accepts either:
 *   - A Bearer token (CLI / MCP) — resolved via cli-auth.ts
 *   - A session cookie (web UI) — already populated by hooks.server.ts
 *     into event.locals.user.
 *
 * Returns { userId, scopes } on success or null on failure. `scopes` is empty
 * for web sessions and for legacy/default (unscoped) CLI tokens — callers that
 * gate on a scope should use `bearerScopesAllow(who.scopes, '<scope>')`, which
 * treats empty scopes as full access.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { authenticateBearer } from './cli-auth';

export async function resolveRequestUserId(
  event: RequestEvent,
): Promise<{ userId: string; scopes: string[] } | null> {
  // Web session takes precedence — already validated by the hook.
  if (event.locals.user) {
    return { userId: event.locals.user.id, scopes: [] };
  }

  // Fall back to CLI Bearer token.
  if (!event.platform?.env.DB) return null;
  const auth = await authenticateBearer(
    event.request.headers.get('authorization'),
    event.platform.env.DB,
  );
  if (!auth) return null;
  return { userId: auth.userId, scopes: auth.scopes };
}
