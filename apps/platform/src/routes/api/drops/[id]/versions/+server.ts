import { json, error, type RequestEvent } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveRequestUserId } from '$server/auth/resolve-user';
import {
  clientIp,
  createDropVersion,
  filesFromFormData,
  filesFromJsonPayload,
  hashIp,
  listDropVersions,
  rollbackDropVersion,
} from '$server/drops/service';

type ParsedDropUpload =
  | Awaited<ReturnType<typeof filesFromFormData>>
  | ReturnType<typeof filesFromJsonPayload>;

export const GET: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const who = await resolveRequestUserId(event).catch(() => null);
  const result = await listDropVersions({
    db: env.DB,
    id: event.params.id,
    ownerUserId: who?.userId ?? null,
    deleteToken: deleteTokenFromRequest(event.request),
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
  });

  if (!result.ok) return json({ error: result.error }, { status: result.status });
  return json({
    success: true,
    versions: result.versions.map((version) => ({
      id: version.id,
      version_number: version.versionNumber,
      url: version.url,
      entry_path: version.entryPath,
      drop_mode: version.dropMode,
      entry_kind: version.entryKind,
      total_bytes: version.totalBytes,
      file_count: version.fileCount,
      created_at: version.createdAt,
      active: version.active,
    })),
  });
};

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB || !env?.APPS) throw error(500, 'platform bindings unavailable');

  const who = await resolveRequestUserId(event).catch(() => null);
  const parsed = await parseDropUpload(event);
  if ('error' in parsed) return json({ error: parsed.error }, { status: 400 });

  const result = await createDropVersion({
    db: env.DB,
    r2: env.APPS,
    kv: env.CACHE,
    id: event.params.id,
    files: parsed.files,
    ownerUserId: who?.userId ?? null,
    deleteToken: deleteTokenFromRequest(event.request),
    ipHash: await hashIp(clientIp(event.request)),
    title: parsed.title,
    ttlHours: parsed.ttlHours,
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
    sealVersion: 'sealVersion' in parsed ? parsed.sealVersion : undefined,
    meta: 'meta' in parsed ? parsed.meta : undefined,
    dropMode: 'dropMode' in parsed ? parsed.dropMode : undefined,
  });

  if (!result.ok) {
    return json(
      {
        error: result.error,
        reason: result.reason,
        retry_after_ms: result.retryAfterMs,
        scan: result.scan,
      },
      {
        status: result.status,
        headers: result.retryAfterMs
          ? { 'retry-after': String(Math.ceil(result.retryAfterMs / 1000)) }
          : undefined,
      },
    );
  }

  return json(
    {
      success: true,
      id: result.id,
      url: result.url,
      status: 'live',
      expires_at: result.expiresAt,
      files: result.files,
      total_bytes: result.totalBytes,
      version: result.version,
      entry_path: result.entryPath,
      drop_mode: result.dropMode,
      entry_kind: result.entryKind,
    },
    { status: 201 },
  );
};

export const PATCH: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const who = await resolveRequestUserId(event).catch(() => null);
  const payload = await event.request.json().catch(() => ({}));
  const versionNumber = Number(
    typeof payload === 'object' && payload && 'version_number' in payload
      ? (payload as Record<string, unknown>).version_number
      : undefined,
  );

  const result = await rollbackDropVersion({
    db: env.DB,
    kv: env.CACHE,
    id: event.params.id,
    versionNumber,
    ownerUserId: who?.userId ?? null,
    deleteToken: deleteTokenFromRequest(event.request),
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
  });

  if (!result.ok) {
    return json(
      {
        error: result.error,
        reason: result.reason,
      },
      { status: result.status },
    );
  }

  return json({
    success: true,
    id: result.id,
    url: result.url,
    status: 'live',
    expires_at: result.expiresAt,
    files: result.files,
    total_bytes: result.totalBytes,
    version: result.version,
    entry_path: result.entryPath,
    drop_mode: result.dropMode,
    entry_kind: result.entryKind,
  });
};

async function parseDropUpload(event: RequestEvent): Promise<ParsedDropUpload> {
  const contentType = event.request.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      return filesFromJsonPayload(await event.request.json());
    } catch {
      return { error: 'invalid_json' };
    }
  }
  try {
    return await filesFromFormData(await event.request.formData());
  } catch {
    return { error: 'invalid_form' };
  }
}

function deleteTokenFromRequest(request: Request): string | null {
  const explicit = request.headers.get('x-shippie-drop-delete-token');
  if (explicit?.trim()) return explicit.trim();
  const auth = request.headers.get('authorization')?.trim() ?? '';
  const match = auth.match(/^DropDelete\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}
