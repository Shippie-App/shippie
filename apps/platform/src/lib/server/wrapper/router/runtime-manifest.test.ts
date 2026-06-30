import { describe, expect, test } from 'vitest';
import type { KVNamespace, R2Bucket } from '@cloudflare/workers-types';
import {
  LEGACY_RUNTIME_RELEASE_ID,
  handleRuntimeManifest,
  resolveRuntimeRelease,
} from './runtime-manifest';
import type { WrapperContext, WrapperEnv } from '../env';

function r2With(objects: Record<string, string>): R2Bucket {
  return {
    get: async (key: string) => {
      const value = objects[key];
      if (!value) return null;
      return {
        key,
        size: value.length,
        arrayBuffer: async () => new TextEncoder().encode(value).buffer,
        text: async () => value,
        json: async () => JSON.parse(value),
      };
    },
    head: async () => null,
    put: async () => null,
    delete: async () => undefined,
    list: async () => ({ objects: [], truncated: false, delimitedPrefixes: [] }),
  } as unknown as R2Bucket;
}

function kvWith(values: Record<string, string> = {}): KVNamespace {
  return {
    get: async (key: string, opts?: { type?: string }) => {
      const value = values[key] ?? null;
      if (opts?.type === 'json' && value) return JSON.parse(value);
      return value;
    },
    put: async () => undefined,
    delete: async () => undefined,
    list: async () => ({ keys: [], list_complete: true, cursor: '' }),
  } as unknown as KVNamespace;
}

function ctx(objects: Record<string, string>, kv: KVNamespace = kvWith()): WrapperContext {
  return {
    request: new Request('https://demo.shippie.app/__shippie/runtime-manifest.json'),
    env: {
      PLATFORM_ASSETS: r2With(objects),
      CACHE: kv,
    } as unknown as WrapperEnv,
    slug: 'demo',
    traceId: 'test',
  };
}

const release = {
  schema: 'shippie.runtime.release.v1',
  release_id: 'r2',
  channel: 'stable',
  assets: {
    sdk: 'sdk/r2/index.global.js',
    local_script: 'local/r2/index.js',
    local_worker: 'local/r2/worker.js',
    sqlite_wasm: 'local/r2/wa-sqlite.wasm',
    sqlite_async_wasm: 'local/r2/wa-sqlite-async.wasm',
  },
  compatibility: { auto_upgrade: true, min_platform_schema: '2026-06-27' },
};

describe('runtime manifest resolution', () => {
  test('resolves the stable channel to an immutable release manifest', async () => {
    const resolved = await resolveRuntimeRelease(
      ctx({
        'runtime/channel/stable.json': JSON.stringify({
          schema: 'shippie.runtime.channel.v1',
          channel: 'stable',
          release_id: 'r2',
          release_manifest: 'runtime/releases/r2.json',
        }),
        'runtime/releases/r2.json': JSON.stringify(release),
      }),
    );

    expect(resolved.source).toBe('release');
    expect(resolved.release.release_id).toBe('r2');
    expect(resolved.release.assets.local_worker).toBe('local/r2/worker.js');
  });

  test('falls back to the legacy latest runtime when manifests are absent', async () => {
    const resolved = await resolveRuntimeRelease(ctx({}));
    expect(resolved.source).toBe('legacy');
    expect(resolved.release.release_id).toBe(LEGACY_RUNTIME_RELEASE_ID);
    expect(resolved.release.assets.sdk).toBe('sdk/v1.latest.js');
  });

  test('serves the app-scoped runtime manifest with short channel caching', async () => {
    const res = await handleRuntimeManifest(
      ctx({
        'runtime/channel/stable.json': JSON.stringify({
          schema: 'shippie.runtime.channel.v1',
          channel: 'stable',
          release_id: 'r2',
          release_manifest: 'runtime/releases/r2.json',
        }),
        'runtime/releases/r2.json': JSON.stringify(release),
      }),
    );
    const body = await res.json() as { release_id: string; app: { slug: string } };
    expect(body.release_id).toBe('r2');
    expect(body.app.slug).toBe('demo');
    expect(res.headers.get('Cache-Control')).toContain('max-age=60');
  });
});
