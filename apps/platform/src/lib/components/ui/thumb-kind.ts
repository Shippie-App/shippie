export const THUMB_KINDS = ['sunset', 'hills', 'silentlake', 'dune', 'botanic', 'plum', 'mono'] as const;
export type ThumbArtKind = typeof THUMB_KINDS[number];

const CATEGORY_THUMB: Record<string, ThumbArtKind> = {
  games: 'sunset',
  'food-drink': 'dune',
  social: 'plum',
  'health-fitness': 'botanic',
  tools: 'silentlake',
  news: 'mono',
};

/** Stable, OFFLINE thumb kind from category (preferred) else a hash of the slug. No network. */
export function thumbKindFor(input: { slug: string; category?: string | null }): ThumbArtKind {
  const c = input.category?.toLowerCase().replace(/\s+/g, '-');
  if (c && CATEGORY_THUMB[c]) return CATEGORY_THUMB[c];
  let h = 0;
  for (const ch of input.slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return THUMB_KINDS[h % THUMB_KINDS.length];
}
