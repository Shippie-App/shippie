/**
 * Display text normalisation for marketplace surfaces.
 *
 * Server + client both import from here. No string munging inside
 * components — call the helpers so the rules stay in one place.
 */

import type { AppKind } from '$lib/types/app-kind';

export const CATEGORY_LABELS: Record<string, string> = {
  arcade: 'Arcade',
  creative: 'Creative',
  creativity: 'Creative',
  'food-drink': 'Food',
  games: 'Games',
  'health-fitness': 'Health',
  lifestyle: 'Life',
  productivity: 'Work',
  social: 'Social',
  tools: 'Tools',
};

const CATEGORY_ORDER = ['food-drink', 'health-fitness', 'productivity', 'lifestyle', 'creative', 'creativity', 'social', 'games', 'tools'] as const;

/**
 * Slug → human label. Unknown slugs are title-cased on the wire so a
 * new category doesn't render as `ux-research` until someone updates
 * the table.
 */
export function displayCategory(slug: string | null | undefined): string {
  if (!slug) return 'Apps';
  const known = CATEGORY_LABELS[slug];
  if (known) return known;
  return slug
    .split(/[-_\s]+/)
    .map((part) => {
      if (part.toLowerCase() === 'tools') return 'Tools';
      return part.length ? part[0].toUpperCase() + part.slice(1) : part;
    })
    .join(' ');
}

export function sortCategories(categories: readonly string[]): string[] {
  return [...categories].sort((a, b) => {
    const ai = CATEGORY_ORDER.indexOf(a as (typeof CATEGORY_ORDER)[number]);
    const bi = CATEGORY_ORDER.indexOf(b as (typeof CATEGORY_ORDER)[number]);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return displayCategory(a).localeCompare(displayCategory(b));
  });
}

export const TITLE_MAX = 32;

/**
 * Trim and hard-cap title to TITLE_MAX. The card itself wraps to two
 * lines via line-clamp; this is the catastrophic-input floor.
 */
export function titleCap(name: string | null | undefined, max = TITLE_MAX): string {
  const cleaned = (name ?? '').trim();
  if (cleaned.length <= max) return cleaned;
  return cleaned.slice(0, max - 1).trimEnd() + '…';
}

export const BLURB_MIN = 80;
export const BLURB_MAX = 110;

/**
 * Clip description to BLURB_MAX with a soft word-boundary break. We
 * never expand short blurbs — that's a content job, not a runtime one.
 * The card uses line-clamp for visual fade; this cap is the data floor
 * so screen-reader output and og:description don't run away.
 */
export function normaliseBlurb(text: string | null | undefined, max = BLURB_MAX): string {
  const cleaned = (text ?? '').trim().replace(/\s+/g, ' ');
  if (cleaned.length <= max) return cleaned;
  const slice = cleaned.slice(0, max);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;
  return trimmed.replace(/[.,;:!?-]+$/, '') + '…';
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Recency label for a "last opened" timestamp. Returns null past the
 * 7-day window so cards stop carrying stale recency.
 */
export function formatRecency(
  lastOpened: number | string | Date | null | undefined,
  now: number = Date.now(),
): string | null {
  if (lastOpened == null) return null;
  const opened = lastOpened instanceof Date ? lastOpened.getTime() : new Date(lastOpened).getTime();
  if (!Number.isFinite(opened)) return null;
  const diff = now - opened;
  if (diff < 0) return 'Just now';
  if (diff < HOUR_MS) return 'Just now';
  if (diff < DAY_MS) return 'Opened today';
  const days = Math.floor(diff / DAY_MS);
  if (days >= 7) return null;
  if (days === 1) return 'Opened 1 day ago';
  return `Opened ${days} days ago`;
}

export function kindPillLabel(kind: AppKind | null | undefined): string | null {
  if (kind === 'connected') return 'connected';
  if (kind === 'cloud') return 'cloud';
  return null;
}

export function kindAriaLabel(kind: AppKind | null | undefined): string {
  if (kind === 'local') return 'Local app — runs on this device, works offline';
  if (kind === 'connected') return 'Connected app — local data plus live signals';
  if (kind === 'cloud') return 'Cloud app — needs internet, data lives at the maker';
  return 'App kind not yet verified';
}
