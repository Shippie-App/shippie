/**
 * /__shippie/manifest — synthesized PWA manifest. Ported from
 * services/worker/src/router/manifest.ts.
 *
 * Merges (lowest → highest precedence):
 *   - platform defaults
 *   - apps:{slug}:profile (AppProfile from @shippie/analyse — smart defaults)
 *   - apps:{slug}:meta    (name, theme_color, background_color)
 *   - apps:{slug}:pwa     (maker-declared overrides validated at deploy time)
 */
import type { WrapperContext } from '../env';

interface AppMeta {
  name?: string;
  description?: string | null;
  theme_color?: string;
  background_color?: string;
  presentation?: {
    icon?: string;
    icons?: {
      '192'?: string;
      '512'?: string;
      maskable?: string;
    };
    share?: {
      description?: string;
    };
  };
}

/**
 * Subset of @shippie/analyse's AppProfile shape we read here. Structural
 * typing keeps this module decoupled from the analyser package while
 * still benefiting from the deploy-time signals.
 */
interface AppProfileLite {
  inferredName?: string;
  design?: {
    primaryColor?: string | null;
    backgroundColor?: string | null;
    iconHrefs?: readonly string[];
  };
}

interface AppPwaOverrides {
  id?: string;
  short_name?: string;
  description?: string;
  start_url?: string;
  scope?: string;
  display?: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser';
  display_override?: readonly string[];
  orientation?: 'any' | 'portrait' | 'landscape';
  categories?: readonly string[];
  launch_handler?: { client_mode?: string | readonly string[] };
  share_target?: {
    action: string;
    method?: 'GET' | 'POST';
    enctype?: string;
    params?: Record<string, string>;
  };
  screenshots?: readonly {
    src: string;
    sizes: string;
    type: string;
    form_factor?: string;
    label?: string;
  }[];
  protocol_handlers?: readonly { protocol: string; url: string }[];
}

async function readJson<T>(
  cache: WrapperContext['env']['CACHE'],
  key: string
): Promise<T | null> {
  const raw = await cache.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function handleManifest(ctx: WrapperContext): Promise<Response> {
  const [meta, pwa, profile] = await Promise.all([
    readJson<AppMeta>(ctx.env.CACHE, `apps:${ctx.slug}:meta`),
    readJson<AppPwaOverrides>(ctx.env.CACHE, `apps:${ctx.slug}:pwa`),
    readJson<AppProfileLite>(ctx.env.CACHE, `apps:${ctx.slug}:profile`)
  ]);

  // Smart defaults from the AppProfile fill gaps the maker hasn't
  // declared. Maker-declared meta + pwa overrides always win.
  const inferredName = profile?.inferredName?.trim();
  const name = meta?.name ?? inferredName ?? ctx.slug;
  const shortName = pwa?.short_name ?? deriveShortName(name);
  const icons = buildIcons(meta);

  const manifest = {
    name,
    short_name: shortName,
    description: pwa?.description ?? meta?.presentation?.share?.description ?? meta?.description ?? `Built with Shippie.`,
    id: pwa?.id ?? `/?app=${ctx.slug}`,
    start_url: pwa?.start_url ?? '/',
    scope: pwa?.scope ?? '/',
    display: pwa?.display ?? 'standalone',
    display_override: pwa?.display_override ?? ['standalone', 'minimal-ui'],
    orientation: pwa?.orientation ?? 'portrait',
    theme_color: meta?.theme_color ?? profile?.design?.primaryColor ?? '#f97316',
    background_color: meta?.background_color ?? profile?.design?.backgroundColor ?? '#ffffff',
    launch_handler: pwa?.launch_handler ?? {
      client_mode: ['navigate-existing', 'auto']
    },
    categories: pwa?.categories ?? [],
    icons,
    ...(pwa?.screenshots ? { screenshots: pwa.screenshots } : {}),
    ...(pwa?.share_target ? { share_target: pwa.share_target } : {}),
    ...(pwa?.protocol_handlers ? { protocol_handlers: pwa.protocol_handlers } : {})
  };

  return new Response(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'public, max-age=3600'
    }
  });
}

function buildIcons(meta: AppMeta | null): Array<{ src: string; sizes: string; type: string; purpose: string }> {
  const icon192 = meta?.presentation?.icons?.['192'] ?? '/__shippie/icons/192.png';
  const icon512 = meta?.presentation?.icons?.['512'] ?? meta?.presentation?.icon ?? '/__shippie/icons/512.png';
  const maskable = meta?.presentation?.icons?.maskable ?? icon512;
  return [
    iconEntry(icon192, '192x192', 'any'),
    iconEntry(icon512, '512x512', 'any'),
    iconEntry(maskable, '512x512', 'maskable'),
  ];
}

function iconEntry(src: string, sizes: string, purpose: string): { src: string; sizes: string; type: string; purpose: string } {
  return { src, sizes: src.toLowerCase().endsWith('.svg') ? 'any' : sizes, type: iconType(src), purpose };
}

function iconType(src: string): string {
  const lower = src.toLowerCase();
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function deriveShortName(name: string): string {
  if (name.length <= 12) return name;
  const firstWord = name.split(/\s+/)[0] ?? name;
  return firstWord.slice(0, 12);
}
