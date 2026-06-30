import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveRequestUserId } from '$server/auth/resolve-user';
import { deleteDrop } from '$server/drops/service';
import { purgeDropObjects } from '$server/drops/r2-purge';

export const DELETE: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  try {
    const who = await resolveRequestUserId(event).catch(() => null);
    const result = await deleteDrop({
      db: env.DB,
      kv: env.CACHE,
      id: event.params.id,
      ownerUserId: who?.userId ?? null,
      deleteToken: deleteTokenFromRequest(event.request),
    });

    if (!result.ok) return json({ error: result.error }, { status: result.status });

    if (env.APPS) {
      const cleanup = purgeDropObjects({ r2: env.APPS, db: env.DB, dropId: event.params.id }).catch(() => 0);
      const waitUntil = requestWaitUntil(event.platform);
      if (waitUntil) waitUntil(cleanup);
    }

    return json({ success: true, status: 'deleted' }, { status: result.status });
  } catch {
    return json(
      {
        error: 'delete_failed',
        reason: 'Delete did not finish. Try again in a moment.',
      },
      { status: 500 },
    );
  }
};

function deleteTokenFromRequest(request: Request): string | null {
  const explicit = request.headers.get('x-shippie-drop-delete-token');
  if (explicit?.trim()) return explicit.trim();
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^DropDelete\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function requestWaitUntil(platform: App.Platform | undefined): ((promise: Promise<unknown>) => void) | undefined {
  const workerPlatform = platform as (App.Platform & {
    context?: ExecutionContext;
    ctx?: ExecutionContext;
  }) | undefined;
  const context = workerPlatform?.ctx ?? workerPlatform?.context;
  return context?.waitUntil?.bind(context);
}
