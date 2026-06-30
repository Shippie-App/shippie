/**
 * Shared share-card (Open Graph image) builder for apps.
 *
 * `buildAppCardSvg` is a pure SVG-string builder consumed by both
 * /api/apps/[slug]/og.svg (served as-is) and /api/apps/[slug]/og.png
 * (rasterized with resvg-wasm for crawlers that don't render SVG —
 * WhatsApp, iMessage, etc.).
 *
 * `OG_FONT_FAMILY` must match the family name of the font buffer passed to
 * the rasterizer (static/__shippie/og-font.ttf = Inter SemiBold).
 */
import type { D1Database, KVNamespace } from '@cloudflare/workers-types';
import { canonicalShowcaseSlug, isFirstPartyShowcase } from '$lib/showcase-slugs';
import { curatedApps, initials } from '$lib/container/state';
import { firstPartyPresentationFor } from '$lib/_generated/first-party-presentation';
import { getDrizzleClient } from '$server/db/client';
import { findBySlug } from '$server/db/queries/apps';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const OG_FONT_FAMILY = 'Inter';

const DEFAULT_ACCENT = '#1B6B5C';
const DEFAULT_BG = '#070A0D';
const FONT = `font-family="${OG_FONT_FAMILY}, Arial, Helvetica, sans-serif"`;

export type AppShareMeta = {
  slug: string;
  name: string;
  description: string;
  category: string;
  accent: string;
  background: string;
  iconUrl: string | null;
  logoUrl: string | null;
  shareImageUrl: string | null;
  directImageUrl: string | null;
};

/**
 * Structural slice of a SvelteKit request event — both og endpoints pass
 * their event straight through.
 */
export interface AppShareMetaEvent {
  params: { slug: string };
  url?: URL;
  platform?: { env: { DB?: D1Database; CACHE?: KVNamespace } };
}

interface RuntimeShareMeta {
  name?: string;
  tagline?: string | null;
  description?: string | null;
  category?: string | null;
  theme_color?: string;
  background_color?: string;
  presentation?: {
    icon?: string;
    logo?: string;
    share?: {
      title?: string;
      description?: string;
      image?: string;
      template?: 'app-card' | 'image';
    };
  };
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => (
    {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&apos;',
    }[char] ?? char
  ));
}

export function cleanColor(value: string | null | undefined, fallback = DEFAULT_ACCENT): string {
  return /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : fallback;
}

function absoluteUrl(value: string | null | undefined, origin: string): string | null {
  if (!value) return null;
  try {
    return new URL(value, origin).toString();
  } catch {
    return null;
  }
}

function wrapWords(input: string, maxChars: number, maxLines: number): string[] {
  const words = input.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  const out = lines.map((line) => line.length > maxChars + 8 ? `${line.slice(0, maxChars + 5)}...` : line);
  if (words.join(' ').length > out.join(' ').length && out.length > 0) {
    out[out.length - 1] = out[out.length - 1].replace(/\.*$/, '...');
  }
  return out.length > 0 ? out : ['Shippie app'];
}

export function buildAppCardSvg(meta: AppShareMeta, origin: string): string {
  const accent = cleanColor(meta.accent);
  const background = cleanColor(meta.background, DEFAULT_BG);
  const titleLines = wrapWords(meta.name, 17, 2);
  const bodyLines = wrapWords(meta.description, 52, 3);
  const mark = initials(meta.name || meta.slug).slice(0, 3) || 'S';
  const iconUrl = absoluteUrl(meta.iconUrl, origin);
  const logoUrl = absoluteUrl(meta.logoUrl, origin);
  const shareImageUrl = absoluteUrl(meta.shareImageUrl, origin);
  const titleSize = titleLines.length > 1 ? 72 : 92;
  const title = titleLines
    .map((line, i) => `<text x="84" y="${220 + i * 80}" ${FONT} font-size="${titleSize}" font-weight="850" fill="#fff">${escapeXml(line)}</text>`)
    .join('');
  const bodyY = 284 + titleLines.length * 70;
  const body = bodyLines
    .map((line, i) => `<text x="84" y="${bodyY + i * 39}" ${FONT} font-size="28" font-weight="500" fill="rgba(255,255,255,0.77)">${escapeXml(line)}</text>`)
    .join('');
  const appUrl = `shippie.app/${meta.slug}`;
  const identityImage = logoUrl ?? iconUrl;
  const identity = identityImage
    ? `<image href="${escapeXml(identityImage)}" x="838" y="112" width="250" height="104" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="963" y="181" ${FONT} font-size="74" font-weight="850" text-anchor="middle" fill="#fff">${escapeXml(mark)}</text>`;
  const hero = shareImageUrl
    ? `<image href="${escapeXml(shareImageUrl)}" x="774" y="250" width="362" height="236" preserveAspectRatio="xMidYMid slice" clip-path="url(#heroClip)"/>`
    : `<g>
        <rect x="774" y="250" width="362" height="236" rx="30" fill="${accent}" opacity="0.28"/>
        <text x="955" y="394" ${FONT} font-size="88" font-weight="850" text-anchor="middle" fill="#fff">${escapeXml(mark)}</text>
      </g>`;
  const iconBadge = iconUrl
    ? `<image href="${escapeXml(iconUrl)}" x="734" y="206" width="96" height="96" preserveAspectRatio="xMidYMid slice" clip-path="url(#badgeClip)"/>`
    : `<text x="782" y="270" ${FONT} font-size="38" font-weight="850" text-anchor="middle" fill="#fff">${escapeXml(mark)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" role="img" aria-label="${escapeXml(meta.name)} on Shippie">
  <defs>
    <linearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.44"/>
      <stop offset="54%" stop-color="${accent}" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.06"/>
    </linearGradient>
    <clipPath id="heroClip">
      <rect x="774" y="250" width="362" height="236" rx="30"/>
    </clipPath>
    <clipPath id="badgeClip">
      <rect x="734" y="206" width="96" height="96" rx="24"/>
    </clipPath>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${background}"/>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#wash)"/>
  <path d="M0 516 C177 452 350 498 516 433 C681 369 811 243 1200 278 L1200 630 L0 630 Z" fill="${accent}" opacity="0.16"/>
  <rect x="48" y="48" width="1104" height="534" rx="34" fill="rgba(255,255,255,0.048)" stroke="rgba(255,255,255,0.13)"/>
  <text x="84" y="124" ${FONT} font-size="22" font-weight="850" fill="${accent}">SHIPPIE APP</text>
  ${title}
  ${body}
  <rect x="742" y="82" width="396" height="434" rx="36" fill="rgba(0,0,0,0.24)" stroke="rgba(255,255,255,0.14)"/>
  ${identity}
  ${hero}
  <rect x="734" y="206" width="96" height="96" rx="24" fill="${accent}" stroke="rgba(255,255,255,0.34)" stroke-width="2"/>
  ${iconBadge}
  <text x="955" y="542" ${FONT} font-size="22" font-weight="800" text-anchor="middle" fill="rgba(255,255,255,0.68)">${escapeXml(meta.category.toUpperCase())}</text>
  <text x="84" y="526" ${FONT} font-size="30" font-weight="850" fill="#fff">${escapeXml(appUrl)}</text>
  <text x="1120" y="526" ${FONT} font-size="24" font-weight="750" text-anchor="end" fill="rgba(255,255,255,0.58)">shared link</text>
</svg>`;
}

/**
 * Resolve share metadata for a slug, mirroring the og.svg visibility rules:
 * archived/private/team apps return null (→ 404), D1 wins over the bundled
 * first-party manifest, unknown slugs return null.
 */
export async function loadAppShareMeta(event: AppShareMetaEvent): Promise<AppShareMeta | null> {
  const slug = canonicalShowcaseSlug(event.params.slug);
  const runtimeMeta = await readRuntimeShareMeta(event.platform?.env.CACHE, slug);
  if (event.platform?.env.DB) {
    try {
      const app = await findBySlug(getDrizzleClient(event.platform.env.DB), slug);
      if (app) {
        if (app.isArchived || app.visibilityScope === 'private' || app.visibilityScope === 'team') {
          return null;
        }
        return {
          slug: app.slug,
          name: runtimeMeta?.presentation?.share?.title ?? app.name,
          description:
            runtimeMeta?.presentation?.share?.description ??
            app.tagline ??
            app.description ??
            `${app.name} on Shippie.`,
          category: app.category,
          accent: cleanColor(runtimeMeta?.theme_color ?? app.themeColor),
          background: cleanColor(runtimeMeta?.background_color ?? app.backgroundColor, DEFAULT_BG),
          iconUrl: absoluteAsset(runtimeMeta?.presentation?.icon, event.url, slug) ?? app.iconUrl,
          logoUrl: absoluteAsset(runtimeMeta?.presentation?.logo, event.url, slug),
          shareImageUrl: absoluteAsset(runtimeMeta?.presentation?.share?.image, event.url, slug) ?? app.screenshotUrls?.[0] ?? null,
          directImageUrl:
            runtimeMeta?.presentation?.share?.template === 'image'
              ? absoluteAsset(runtimeMeta.presentation.share.image, event.url, slug)
              : null,
        };
      }
    } catch {
      // Fall through to the bundled first-party manifest when D1 is unavailable.
    }
  }

  if (!isFirstPartyShowcase(slug)) return null;
  const app = curatedApps.find((item) => item.slug === slug);
  if (!app || app.visibility === 'private' || app.visibility === 'team') return null;
  const presentation = firstPartyPresentationFor(slug);
  return {
    slug: app.slug,
    name: presentation?.share?.title ?? app.name,
    description: presentation?.share?.description ?? app.description,
    category: app.category ?? 'tools',
    accent: cleanColor(app.accent),
    background: DEFAULT_BG,
    iconUrl: presentation?.icon ?? app.iconUrl ?? null,
    logoUrl: presentation?.logo ?? null,
    shareImageUrl: presentation?.share?.image ?? null,
    directImageUrl: presentation?.share?.template === 'image' ? (presentation.share.image ?? null) : null,
  };
}

async function readRuntimeShareMeta(cache: KVNamespace | undefined, slug: string): Promise<RuntimeShareMeta | null> {
  if (!cache) return null;
  const raw = await cache.get(`apps:${slug}:meta`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RuntimeShareMeta;
  } catch {
    return null;
  }
}

function absoluteAsset(path: string | null | undefined, requestUrl: URL | undefined, slug: string): string | null {
  if (!path) return null;
  try {
    if (/^https:\/\//i.test(path)) return new URL(path).toString();
    if (path.startsWith('/__shippie/')) return path;
    return new URL(path, appOriginFor(requestUrl, slug)).toString();
  } catch {
    return null;
  }
}

function appOriginFor(requestUrl: URL | undefined, slug: string): string {
  if (!requestUrl) return 'https://shippie.app';
  const host = requestUrl.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) {
    return requestUrl.origin;
  }
  return `${requestUrl.protocol}//${slug}.${host}`;
}
