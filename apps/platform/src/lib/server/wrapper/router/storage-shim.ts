import type { WrapperContext } from '../env';
import { STORAGE_SHIM_JS } from './storage-shim-source';

/**
 * GET /__shippie/storage-shim.js — the localStorage→on-device-shadow shim,
 * injected into served maker apps before their own scripts. Served inline
 * (it's tiny, self-contained); no R2 asset.
 */
export function handleStorageShim(_ctx: WrapperContext): Response {
  return new Response(STORAGE_SHIM_JS, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
