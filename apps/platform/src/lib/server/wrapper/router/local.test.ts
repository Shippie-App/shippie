import { describe, expect, test } from 'vitest';
import type { KVNamespace, R2Bucket } from '@cloudflare/workers-types';
import { handleLocalAsset, handleLocalScript } from './local';
import type { WrapperContext, WrapperEnv } from '../env';

function r2With(objects: Record<string, string | Uint8Array>, requested: string[]): R2Bucket {
  return {
    get: async (key: string) => {
      requested.push(key);
      const value = objects[key];
      if (!value) return null;
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
      return {
        key,
        size: bytes.byteLength,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        text: async () => new TextDecoder().decode(bytes),
        json: async () => JSON.parse(new TextDecoder().decode(bytes)),
      };
    },
    head: async () => null,
    put: async () => null,
    delete: async () => undefined,
    list: async () => ({ objects: [], truncated: false, delimitedPrefixes: [] }),
  } as unknown as R2Bucket;
}

function kv(): KVNamespace {
  return {
    get: async () => null,
    put: async () => undefined,
    delete: async () => undefined,
    list: async () => ({ keys: [], list_complete: true, cursor: '' }),
  } as unknown as KVNamespace;
}

function ctx(objects: Record<string, string | Uint8Array>, requested: string[]): WrapperContext {
  return {
    request: new Request('https://demo.shippie.app/__shippie/local.js'),
    env: { PLATFORM_ASSETS: r2With(objects, requested), CACHE: kv() } as unknown as WrapperEnv,
    slug: 'demo',
    traceId: 'test',
  };
}

const release = JSON.stringify({
  schema: 'shippie.runtime.release.v1',
  release_id: 'r3',
  channel: 'stable',
  assets: {
    sdk: 'sdk/r3/index.global.js',
    local_script: 'local/r3/index.js',
    local_worker: 'local/r3/worker.js',
    sqlite_wasm: 'local/r3/wa-sqlite.wasm',
    sqlite_async_wasm: 'local/r3/wa-sqlite-async.wasm',
  },
  compatibility: { auto_upgrade: true },
});

const channel = JSON.stringify({
  schema: 'shippie.runtime.channel.v1',
  channel: 'stable',
  release_id: 'r3',
  release_manifest: 'runtime/releases/r3.json',
});

describe('local runtime router', () => {
  test('serves the content-addressed local script', async () => {
    const requested: string[] = [];
    const res = await handleLocalScript(
      ctx({
        'runtime/channel/stable.json': channel,
        'runtime/releases/r3.json': release,
        'local/r3/index.js': 'window.shippie = window.shippie || {};',
      }, requested),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('X-Shippie-Runtime-Release')).toBe('r3');
    expect(await res.text()).toContain('window.shippie');
    expect(requested).toEqual([
      'runtime/channel/stable.json',
      'runtime/releases/r3.json',
      'local/r3/index.js',
    ]);
  });

  test('serves release worker assets with immutable caching', async () => {
    const requested: string[] = [];
    const res = await handleLocalAsset(
      ctx({
        'runtime/channel/stable.json': channel,
        'runtime/releases/r3.json': release,
        'local/r3/worker.js': 'self.onmessage = function () {};',
      }, requested),
      'worker.latest.js',
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('immutable');
    expect(res.headers.get('X-Shippie-Runtime-Release')).toBe('r3');
    expect(requested).toEqual([
      'runtime/channel/stable.json',
      'runtime/releases/r3.json',
      'local/r3/worker.js',
    ]);
  });

  test('keeps legacy worker fallback short cached instead of immutable', async () => {
    const requested: string[] = [];
    const res = await handleLocalAsset(
      ctx({ 'local/worker.latest.js': 'self.onmessage = function () {};' }, requested),
      'worker.latest.js',
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600');
    expect(res.headers.get('Cache-Control')).not.toContain('immutable');
  });
});
