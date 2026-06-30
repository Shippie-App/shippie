/**
 * /__shippie/icons/{size}.png — per-app icons + platform fallback.
 * Ported from services/worker/src/router/icons.ts.
 */
import type { WrapperContext } from '../env';
import { toResponseBody } from '../bytes';
import { defaultIconBase64 } from './default-icons';

interface RuntimeMeta {
  presentation?: {
    icon?: string;
    icons?: Record<string, string | undefined>;
  };
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function handleIcon(
  ctx: WrapperContext,
  sizeParam: string
): Promise<Response> {
  // Strip .png — accept "192" or "192.png".
  const size = sizeParam.replace(/\.png$/, '');
  if (!/^\d+$/.test(size)) {
    return new Response('Invalid size', { status: 400 });
  }

  const declared = await appDeclaredIcon(ctx, size);
  if (declared) return declared;

  const appIcon = await ctx.env.PLATFORM_ASSETS.get(`icons/${ctx.slug}/${size}.png`);
  if (appIcon) {
    const bytes = new Uint8Array(await appIcon.arrayBuffer());
    return new Response(toResponseBody(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=604800'
      }
    });
  }

  const fallback = await ctx.env.PLATFORM_ASSETS.get(`icons/default/${size}.png`);
  if (fallback) {
    const bytes = new Uint8Array(await fallback.arrayBuffer());
    return new Response(toResponseBody(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600'
      }
    });
  }

  // Final fallback: real bundled brand icons (192/512), never the old 1x1
  // transparent placeholder — a transparent pixel breaks installability.
  return new Response(toResponseBody(base64ToBytes(defaultIconBase64(Number(size)))), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600'
    }
  });
}

async function appDeclaredIcon(ctx: WrapperContext, size: string): Promise<Response | null> {
  if (!ctx.env.CACHE || !ctx.env.APPS) return null;
  const [active, meta] = await Promise.all([
    ctx.env.CACHE.get(`apps:${ctx.slug}:active`),
    readRuntimeMeta(ctx),
  ]);
  if (!active || !meta?.presentation) return null;

  const iconPath = iconPathForSize(meta, size);
  if (!iconPath) return null;
  const key = `apps/${ctx.slug}/v${active}${iconPath}`;
  const obj = await ctx.env.APPS.get(key);
  if (!obj) return null;

  const bytes = new Uint8Array(await obj.arrayBuffer());
  return new Response(toResponseBody(bytes), {
    status: 200,
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? contentTypeForPath(iconPath),
      'Cache-Control': 'public, max-age=604800',
    },
  });
}

async function readRuntimeMeta(ctx: WrapperContext): Promise<RuntimeMeta | null> {
  const raw = await ctx.env.CACHE.get(`apps:${ctx.slug}:meta`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RuntimeMeta;
  } catch {
    return null;
  }
}

function iconPathForSize(meta: RuntimeMeta, size: string): string | null {
  const icons = meta.presentation?.icons;
  return icons?.[size] ?? (size === '180' ? icons?.apple_touch : undefined) ?? meta.presentation?.icon ?? null;
}

function contentTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}
