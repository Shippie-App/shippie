import { json, error, type RequestEvent } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveRequestUserId } from '$server/auth/resolve-user';
import {
  clientIp,
  createDrop,
  filesFromFormData,
  filesFromJsonPayload,
  hashIp,
  listUserDrops,
} from '$server/drops/service';

type ParsedDropUpload =
  | Awaited<ReturnType<typeof filesFromFormData>>
  | ReturnType<typeof filesFromJsonPayload>;

export const GET: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const who = await resolveRequestUserId(event).catch(() => null);
  if (!who) {
    return json({
      success: true,
      identity: 'local',
      drops: [],
      limits: {
        // Mirror the real enforcement in drops/service.ts (hourLimit 5 / liveLimit
        // 10 / MAX_ANON_TTL_HOURS 24). `day` is the live-at-once cap. Keep in sync.
        mode: 'anonymous',
        hour: 5,
        day: 10,
        max_ttl_hours: 24,
      },
    });
  }

  const drops = await listUserDrops({
    db: env.DB,
    ownerUserId: who.userId,
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
  });

  return json({
    success: true,
    identity: 'account',
    drops: drops.map((drop) => ({
      id: drop.id,
      title: drop.title,
      privacy: drop.privacy,
      source: drop.source,
      state: drop.state,
      url: drop.url,
      entry_path: drop.entryPath,
      drop_mode: drop.dropMode,
      entry_kind: drop.entryKind,
      total_bytes: drop.totalBytes,
      file_count: drop.fileCount,
      scan_status: drop.scanStatus,
      expires_at: drop.expiresAt,
      created_at: drop.createdAt,
      updated_at: drop.updatedAt,
      deleted_at: drop.deletedAt,
      suspended_at: drop.suspendedAt,
      version_count: drop.versionCount,
      latest_version: drop.latestVersion,
      active_version: drop.activeVersion,
    })),
    limits: {
      // Mirror drops/service.ts: hourLimit 30 / liveLimit 100 / MAX_AUTHED_TTL_HOURS
      // 400*24. The 168 here understated the real cap (long-lived cards). Keep in sync.
      mode: 'signed_in',
      hour: 30,
      day: 100,
      max_ttl_hours: 400 * 24,
    },
  });
};

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB || !env?.APPS) throw error(500, 'platform bindings unavailable');

  const who = await resolveRequestUserId(event).catch(() => null);
  const parsed = await parseDropUpload(event);
  if ('error' in parsed) return json({ error: parsed.error }, { status: 400 });

  const result = await createDrop({
    db: env.DB,
    r2: env.APPS,
    kv: env.CACHE,
    files: parsed.files,
    ownerUserId: who?.userId ?? null,
    ipHash: await hashIp(clientIp(event.request)),
    source: parsed.source ?? sourceFromRequest(event.request),
    privacy: parsed.privacy ?? 'shareable',
    title: parsed.title,
    ttlHours: parsed.ttlHours,
    publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
    collect: parsed.collect,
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
      delete_token: result.deleteToken,
      files: result.files,
      total_bytes: result.totalBytes,
      entry_path: result.entryPath,
      drop_mode: result.dropMode,
      entry_kind: result.entryKind,
      collect: result.collect
        ? {
            collection_id: result.collect.collectionId,
            read_token: result.collect.readToken,
            mode: result.collect.mode,
          }
        : undefined,
    },
    { status: 201 },
  );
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

function sourceFromRequest(request: Request): 'api' | 'mcp' | 'cli' | 'web' {
  const source = request.headers.get('x-shippie-source')?.trim().toLowerCase();
  return source === 'mcp' || source === 'cli' || source === 'web' ? source : 'api';
}
