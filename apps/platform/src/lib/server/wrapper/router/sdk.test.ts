import { describe, expect, test } from 'vitest';
import type { R2Bucket } from '@cloudflare/workers-types';
import { handleSdk } from './sdk';
import type { WrapperEnv } from '../env';

function platformAssetsWith(
  objects: Record<string, string | Uint8Array>,
  requested: string[],
): R2Bucket {
  return {
    get: async (key: string) => {
      requested.push(key);
      const value = objects[key];
      if (!value) return null;
      const bytes =
        typeof value === 'string' ? new TextEncoder().encode(value) : value;
      const buf = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      );
      return {
        key,
        size: bytes.byteLength,
        arrayBuffer: async () => buf,
        text: async () => new TextDecoder().decode(bytes),
        json: async () => JSON.parse(new TextDecoder().decode(bytes))
      };
    },
    head: async () => null,
    put: async () => null,
    delete: async () => undefined,
    list: async () => ({
      objects: [],
      truncated: false,
      delimitedPrefixes: []
    })
  } as unknown as R2Bucket;
}

function kvWith(values: Record<string, string> = {}) {
  return {
    get: async (key: string, opts?: { type?: string }) => {
      const value = values[key] ?? null;
      if (opts?.type === 'json' && value) return JSON.parse(value);
      return value;
    },
  };
}

function ctxFor(platformAssets: R2Bucket) {
  return {
    request: new Request('https://demo.shippie.app/__shippie/sdk.js', {
      headers: { host: 'demo.shippie.app' }
    }),
    env: {
      PLATFORM_ASSETS: platformAssets,
      CACHE: kvWith(),
    } as unknown as WrapperEnv,
    slug: 'demo',
    traceId: 'test-trace'
  };
}

describe('handleSdk', () => {
  test('serves the content-addressed SDK bundle from the runtime release', async () => {
    const requested: string[] = [];
    const bundle = "window.shippie = { version: 'production' };";
    const release = JSON.stringify({
      schema: 'shippie.runtime.release.v1',
      release_id: 'r1',
      channel: 'stable',
      assets: {
        sdk: 'sdk/r1/index.global.js',
        local_script: 'local/r1/index.js',
        local_worker: 'local/r1/worker.js',
        sqlite_wasm: 'local/r1/wa-sqlite.wasm',
        sqlite_async_wasm: 'local/r1/wa-sqlite-async.wasm',
      },
      compatibility: { auto_upgrade: true },
    });
    const res = await handleSdk(
      ctxFor(platformAssetsWith({
        'runtime/channel/stable.json': JSON.stringify({
          schema: 'shippie.runtime.channel.v1',
          channel: 'stable',
          release_id: 'r1',
          release_manifest: 'runtime/releases/r1.json',
        }),
        'runtime/releases/r1.json': release,
        'sdk/r1/index.global.js': bundle,
      }, requested))
    );

    expect(requested).toEqual([
      'runtime/channel/stable.json',
      'runtime/releases/r1.json',
      'sdk/r1/index.global.js',
    ]);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/javascript');
    expect(res.headers.get('X-Shippie-Runtime-Release')).toBe('r1');
    expect(res.headers.get('Cache-Control')).toContain(
      'stale-while-revalidate'
    );
    expect(await res.text()).toBe("window.shippie = { version: 'production' };");
  });

  test('falls back to the no-store dev stub when the bundle is not provisioned', async () => {
    const requested: string[] = [];
    const res = await handleSdk(ctxFor(platformAssetsWith({}, requested)));

    expect(requested).toEqual(['runtime/channel/stable.json', 'sdk/v1.latest.js']);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/javascript');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toContain('dev stub');
  });
});
