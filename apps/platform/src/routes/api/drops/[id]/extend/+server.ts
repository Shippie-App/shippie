import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveRequestUserId } from '$server/auth/resolve-user';
import { extendDrop } from '$server/drops/service';

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const parsed = await parseExtendBody(event.request);
  if ('error' in parsed) return json({ error: parsed.error }, { status: 400 });

  const who = await resolveRequestUserId(event).catch(() => null);
  const result = await extendDrop({
    db: env.DB,
    kv: env.CACHE,
    id: event.params.id,
    ownerUserId: who?.userId ?? null,
    deleteToken: parsed.deleteToken ?? deleteTokenFromRequest(event.request),
    ttlHours: parsed.ttlHours,
  });

  if (!result.ok) return json({ error: result.error }, { status: result.status });
  return json({ success: true, expires_at: result.expiresAt }, { status: result.status });
};

async function parseExtendBody(
  request: Request,
): Promise<{ ttlHours: number; deleteToken: string | null } | { error: string }> {
  const contentType = request.headers.get('content-type') ?? '';
  let ttlRaw: unknown;
  let tokenRaw: unknown;

  if (contentType.includes('application/json')) {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return { error: 'invalid_json' };
    }
    ttlRaw = body?.ttl_hours;
    tokenRaw = body?.delete_token;
  } else {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return { error: 'invalid_form' };
    }
    ttlRaw = form.get('ttl_hours');
    tokenRaw = form.get('delete_token');
  }

  const ttlHours = Number(ttlRaw);
  if (!Number.isFinite(ttlHours) || ttlHours <= 0) return { error: 'invalid_ttl' };

  const deleteToken = typeof tokenRaw === 'string' && tokenRaw.trim() ? tokenRaw.trim() : null;
  return { ttlHours, deleteToken };
}

function deleteTokenFromRequest(request: Request): string | null {
  const explicit = request.headers.get('x-shippie-drop-delete-token');
  if (explicit?.trim()) return explicit.trim();
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^DropDelete\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}
