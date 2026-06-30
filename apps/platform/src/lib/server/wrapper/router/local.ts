/**
 * /__shippie/local.js + /__shippie/local/{asset} — Layer-3 lazy boundary.
 * Ported from services/worker/src/router/local.ts.
 */
import type { WrapperContext } from '../env';
import { toResponseBody } from '../bytes';
import { resolveRuntimeRelease } from './runtime-manifest';

const DEV_STUB = `// __shippie/local.js — dev local-runtime boundary
(function () {
  if (typeof globalThis === 'undefined') return;
  const root = globalThis;
  const shippie = root.shippie || {};
  const unsupported = function (feature) {
    return function () {
      const err = new Error('[shippie.local] ' + feature + ' is not implemented in this build');
      err.code = 'unsupported';
      return Promise.reject(err);
    };
  };
  const capabilities = function () {
    var nav = typeof navigator !== 'undefined' ? navigator : {};
    return {
      wasm: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
      opfs: !!(nav.storage && typeof nav.storage.getDirectory === 'function'),
      indexedDb: typeof indexedDB !== 'undefined',
      storageEstimate: !!(nav.storage && typeof nav.storage.estimate === 'function'),
      storagePersist: !!(nav.storage && typeof nav.storage.persist === 'function'),
      webGpu: !!(nav && 'gpu' in nav),
      webWorker: typeof Worker !== 'undefined',
      crypto: typeof crypto !== 'undefined' && !!crypto.subtle
    };
  };
  const existingLocal = shippie.local;
  const isSdkFacade = existingLocal &&
    typeof existingLocal.load === 'function' &&
    typeof existingLocal.intelligence === 'object';
  if (!existingLocal || isSdkFacade) shippie.local = {
    version: 'dev-stub',
    capabilities,
    db: {
      create: unsupported('db.create'),
      insert: unsupported('db.insert'),
      save: unsupported('db.save'),
      query: unsupported('db.query'),
      list: unsupported('db.list'),
      search: unsupported('db.search'),
      vectorSearch: unsupported('db.vectorSearch'),
      update: unsupported('db.update'),
      delete: unsupported('db.delete'),
      count: unsupported('db.count'),
      export: unsupported('db.export'),
      restore: unsupported('db.restore'),
      lastBackup: unsupported('db.lastBackup'),
      usage: unsupported('db.usage'),
      requestPersistence: unsupported('db.requestPersistence')
    },
    files: {
      write: unsupported('files.write'),
      read: unsupported('files.read'),
      list: unsupported('files.list'),
      delete: unsupported('files.delete'),
      usage: unsupported('files.usage'),
      thumbnail: unsupported('files.thumbnail')
    },
    ai: {
      available: function () { return Promise.resolve({ embeddings: false, classification: false, sentiment: false, vision: false, gpu: capabilities().webGpu, wasm: capabilities().wasm }); },
      classify: unsupported('ai.classify'),
      sentiment: unsupported('ai.sentiment'),
      embed: unsupported('ai.embed'),
      labelImage: unsupported('ai.labelImage')
    }
  };
  root.shippie = shippie;
  if (typeof window !== 'undefined') window.shippie = shippie;
})();
`;

const ALLOWED_ASSETS = new Set([
  'wa-sqlite.wasm',
  'wa-sqlite-async.wasm',
  'worker.latest.js'
]);

export async function handleLocalScript(
  ctx: WrapperContext
): Promise<Response> {
  const runtime = await resolveRuntimeRelease(ctx);
  const primaryKey = runtime.release.assets.local_script;
  let obj = await ctx.env.PLATFORM_ASSETS.get(primaryKey);
  if (!obj && primaryKey !== 'local/v1.latest.js') {
    obj = await ctx.env.PLATFORM_ASSETS.get('local/v1.latest.js');
  }
  if (obj) {
    const bytes = new Uint8Array(await obj.arrayBuffer());
    return new Response(toResponseBody(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        'X-Shippie-Runtime-Release': runtime.release.release_id,
      }
    });
  }

  return new Response(DEV_STUB, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export async function handleLocalAsset(
  ctx: WrapperContext,
  asset: string
): Promise<Response> {
  if (!ALLOWED_ASSETS.has(asset)) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  const runtime = await resolveRuntimeRelease(ctx);
  const key = localAssetKey(runtime.release.assets, asset);
  const legacyKey = `local/${asset}`;
  let obj = await ctx.env.PLATFORM_ASSETS.get(key);
  if (!obj && key !== legacyKey) {
    obj = await ctx.env.PLATFORM_ASSETS.get(legacyKey);
  }
  if (!obj) return Response.json({ error: 'not_found' }, { status: 404 });

  const bytes = new Uint8Array(await obj.arrayBuffer());
  const contentType = asset.endsWith('.wasm')
    ? 'application/wasm'
    : 'application/javascript; charset=utf-8';
  return new Response(toResponseBody(bytes), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control':
        runtime.source === 'release'
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Shippie-Runtime-Release': runtime.release.release_id,
    }
  });
}

function localAssetKey(
  assets: {
    local_worker: string;
    sqlite_wasm: string;
    sqlite_async_wasm: string;
  },
  asset: string,
): string {
  if (asset === 'worker.latest.js') return assets.local_worker;
  if (asset === 'wa-sqlite.wasm') return assets.sqlite_wasm;
  if (asset === 'wa-sqlite-async.wasm') return assets.sqlite_async_wasm;
  return `local/${asset}`;
}
