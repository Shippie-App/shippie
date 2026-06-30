/**
 * GET /api/golazo/og?type=mycall|receipts|outsidebet&...  -> 1200x630 PNG
 *
 * The chat-unfurl image for Golazo share links, referenced by <meta og:image>.
 * The SVG composition is built in-process (see golazo-og-svg.ts); it is then
 * rasterized to PNG via the shared resvg-wasm pipeline used by
 * /api/apps/[slug]/og.png. PNG unfurls correctly on WhatsApp, iMessage, and
 * all other crawlers that refuse SVG.
 *
 * The wasm binary and Inter font live in static/__shippie/ (NOT bundled — the
 * wasm doesn't bundle cleanly under the SvelteKit Cloudflare adapter) and are
 * fetched at runtime through the Workers Assets binding (prod) or event.fetch
 * (dev/test). Mirrors the import strategy of /api/apps/[slug]/og.png exactly.
 *
 * On rasterization failure (wasm asset unavailable etc.) we fall back to the
 * raw SVG so the unfurl degrades gracefully rather than 500ing.
 *
 * Params (all optional — a bare URL renders a generic hero):
 *   type   mycall | receipts | outsidebet
 *   name   player / lot name
 *   champ  champion nation name (mycall)
 *   flag   a flag emoji to feature
 *   ob     outside-bet nation (mycall short / outsidebet name)
 *   boot   golden-boot nation short (mycall)
 *   line   the receipts dig (receipts)
 *   pct,bonus  outside-bet stats (outsidebet)
 */
import type { RequestEvent, RequestHandler } from './$types';
import { rasterizeSvgToPng } from '$server/og/rasterize';
import { toResponseBody } from '$server/wrapper/bytes';
import { buildGolazoOgSvg } from './golazo-og-svg';

const W = 1200;
const WASM_PATH = '/__shippie/resvg.wasm';
const FONT_PATH = '/__shippie/og-font.ttf';

// Font bytes are stable for the lifetime of the isolate — fetch once.
let fontCache: Promise<Uint8Array> | null = null;

// Workers forbids compiling wasm from bytes at runtime, so production MUST
// use the statically-imported WebAssembly.Module (bundled by wrangler's
// CompiledWasm rule). The import fails under vite dev / vitest — there the
// fetch-the-bytes path below still works. Cache the probe per isolate.
let wasmModuleCache: Promise<WebAssembly.Module | null> | null = null;

function loadWasmModule(): Promise<WebAssembly.Module | null> {
  if (!wasmModuleCache) {
    wasmModuleCache = import('$server/og/resvg-module')
      .then((mod) => mod.default)
      .catch(() => null);
  }
  return wasmModuleCache;
}

async function fetchStaticAsset(event: RequestEvent, path: string): Promise<Response> {
  const assets = event.platform?.env?.ASSETS;
  if (assets) {
    try {
      const res = await assets.fetch(new Request(new URL(path, event.url.origin)));
      if (res.ok) return res;
    } catch {
      // Fall through to event.fetch.
    }
  }
  const res = await event.fetch(path);
  if (!res.ok) throw new Error(`og asset unavailable: ${path} (${res.status})`);
  return res;
}

function loadFont(event: RequestEvent): Promise<Uint8Array> {
  if (!fontCache) {
    fontCache = fetchStaticAsset(event, FONT_PATH)
      .then(async (res) => new Uint8Array(await res.arrayBuffer()))
      .catch((error: unknown) => {
        fontCache = null;
        throw error;
      });
  }
  return fontCache;
}

export const GET: RequestHandler = async (event) => {
  const svg = buildGolazoOgSvg(event.url.searchParams);

  try {
    const font = await loadFont(event);
    const wasmModule = await loadWasmModule();
    const png = await rasterizeSvgToPng(svg, {
      wasm: () => wasmModule ?? fetchStaticAsset(event, WASM_PATH),
      fonts: [font],
      // The SVG uses Arial/Helvetica; resvg uses the Inter buffer we provide
      // as the fallback for all text (no system fonts in Workers).
      defaultFontFamily: 'Inter',
      width: W,
    });
    return new Response(toResponseBody(png), {
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=86400, s-maxage=604800',
      },
    });
  } catch (error) {
    // Rasterization unavailable (e.g. wasm asset missing in dev). Degrade to
    // SVG so the route never 500s — SVG unfurls on most desktop clients even
    // if WhatsApp/iMessage skip it.
    console.error(
      '[golazo/og] rasterization failed, falling back to SVG',
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
    return new Response(svg, {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'public, max-age=86400, s-maxage=604800',
      },
    });
  }
};
