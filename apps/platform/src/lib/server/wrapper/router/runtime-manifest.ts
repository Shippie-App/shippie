import type { R2Bucket } from '@cloudflare/workers-types';
import type { WrapperContext } from '../env';
import { loadAppMeta } from '../platform-client';

export const RUNTIME_RELEASE_SCHEMA = 'shippie.runtime.release.v1';
export const RUNTIME_CHANNEL_SCHEMA = 'shippie.runtime.channel.v1';
export const DEFAULT_RUNTIME_CHANNEL = 'stable';
export const LEGACY_RUNTIME_RELEASE_ID = 'legacy-latest';

export interface RuntimeReleaseManifest {
  schema: typeof RUNTIME_RELEASE_SCHEMA;
  release_id: string;
  channel: string;
  created_at?: string;
  assets: {
    sdk: string;
    local_script: string;
    local_worker: string;
    sqlite_wasm: string;
    sqlite_async_wasm: string;
  };
  compatibility: {
    auto_upgrade: boolean;
    min_platform_schema?: string;
    notes?: string[];
  };
}

interface RuntimeChannelManifest {
  schema?: string;
  channel?: string;
  release_id?: string;
  release_manifest?: string;
}

export interface RuntimeResolution {
  release: RuntimeReleaseManifest;
  source: 'release' | 'legacy';
  channel_key?: string;
  release_key?: string;
}

export const LEGACY_RUNTIME_RELEASE: RuntimeReleaseManifest = {
  schema: RUNTIME_RELEASE_SCHEMA,
  release_id: LEGACY_RUNTIME_RELEASE_ID,
  channel: 'legacy',
  assets: {
    sdk: 'sdk/v1.latest.js',
    local_script: 'local/v1.latest.js',
    local_worker: 'local/worker.latest.js',
    sqlite_wasm: 'local/wa-sqlite.wasm',
    sqlite_async_wasm: 'local/wa-sqlite-async.wasm',
  },
  compatibility: {
    auto_upgrade: true,
    notes: ['Fallback runtime for buckets without release manifests.'],
  },
};

export async function resolveRuntimeRelease(ctx: WrapperContext): Promise<RuntimeResolution> {
  const meta = await loadAppMeta(ctx.env.CACHE, ctx.slug);
  const pinnedRelease = normalizeToken(meta?.runtime_release);
  if (pinnedRelease) {
    const releaseKey = runtimeReleaseKey(pinnedRelease);
    const release = await readReleaseManifest(ctx.env.PLATFORM_ASSETS, releaseKey);
    if (release) return { release, source: 'release', release_key: releaseKey };
  }

  const channel = normalizeToken(meta?.runtime_channel) ?? DEFAULT_RUNTIME_CHANNEL;
  const channelKey = runtimeChannelKey(channel);
  const channelManifest = await readJsonObject<RuntimeChannelManifest>(
    ctx.env.PLATFORM_ASSETS,
    channelKey,
  );
  const channelReleaseId = normalizeToken(channelManifest?.release_id);
  const releaseKey =
    normalizeObjectKey(channelManifest?.release_manifest) ??
    (channelReleaseId ? runtimeReleaseKey(channelReleaseId) : null);

  if (releaseKey) {
    const release = await readReleaseManifest(ctx.env.PLATFORM_ASSETS, releaseKey);
    if (release) return { release, source: 'release', channel_key: channelKey, release_key: releaseKey };
  }

  return { release: LEGACY_RUNTIME_RELEASE, source: 'legacy' };
}

export async function handleRuntimeManifest(ctx: WrapperContext): Promise<Response> {
  const resolution = await resolveRuntimeRelease(ctx);
  return Response.json(
    {
      ...resolution.release,
      app: {
        slug: ctx.slug,
      },
      resolution: {
        source: resolution.source,
        channel_key: resolution.channel_key,
        release_key: resolution.release_key,
      },
    },
    {
      headers: {
        'Cache-Control':
          resolution.source === 'release'
            ? 'public, max-age=60, stale-while-revalidate=300'
            : 'no-store',
      },
    },
  );
}

export function runtimeReleaseKey(releaseId: string): string {
  return `runtime/releases/${releaseId}.json`;
}

export function runtimeChannelKey(channel: string): string {
  return `runtime/channel/${channel}.json`;
}

async function readReleaseManifest(
  assets: R2Bucket,
  key: string,
): Promise<RuntimeReleaseManifest | null> {
  const raw = await readJsonObject<unknown>(assets, key);
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== RUNTIME_RELEASE_SCHEMA) return null;
  const releaseId = normalizeToken(obj.release_id);
  const channel = normalizeToken(obj.channel);
  const assetsObj = obj.assets && typeof obj.assets === 'object'
    ? (obj.assets as Record<string, unknown>)
    : null;
  if (!releaseId || !channel || !assetsObj) return null;
  const sdk = normalizeObjectKey(assetsObj.sdk);
  const localScript = normalizeObjectKey(assetsObj.local_script);
  const localWorker = normalizeObjectKey(assetsObj.local_worker);
  const sqliteWasm = normalizeObjectKey(assetsObj.sqlite_wasm);
  const sqliteAsyncWasm = normalizeObjectKey(assetsObj.sqlite_async_wasm);
  if (!sdk || !localScript || !localWorker || !sqliteWasm || !sqliteAsyncWasm) return null;
  const compatibility = obj.compatibility && typeof obj.compatibility === 'object'
    ? (obj.compatibility as Record<string, unknown>)
    : {};
  return {
    schema: RUNTIME_RELEASE_SCHEMA,
    release_id: releaseId,
    channel,
    created_at: typeof obj.created_at === 'string' ? obj.created_at : undefined,
    assets: {
      sdk,
      local_script: localScript,
      local_worker: localWorker,
      sqlite_wasm: sqliteWasm,
      sqlite_async_wasm: sqliteAsyncWasm,
    },
    compatibility: {
      auto_upgrade: compatibility.auto_upgrade !== false,
      min_platform_schema:
        typeof compatibility.min_platform_schema === 'string'
          ? compatibility.min_platform_schema
          : undefined,
      notes: Array.isArray(compatibility.notes)
        ? compatibility.notes.filter((note): note is string => typeof note === 'string')
        : undefined,
    },
  };
}

async function readJsonObject<T>(assets: R2Bucket, key: string): Promise<T | null> {
  const obj = await assets.get(key);
  if (!obj) return null;
  try {
    if (typeof obj.json === 'function') return (await obj.json()) as T;
  } catch {
    return null;
  }
  try {
    const text = await obj.text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function normalizeToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[a-zA-Z0-9._-]{1,128}$/.test(trimmed) ? trimmed : null;
}

function normalizeObjectKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..')) return null;
  return trimmed;
}
