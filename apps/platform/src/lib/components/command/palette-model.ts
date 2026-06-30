/**
 * palette-model — pure, framework-free logic for the global ⌘K command
 * palette. The Svelte component (CommandPalette.svelte) is a thin shell over
 * these functions so the ranking / grouping / keyboard behaviour can be tested
 * directly with vitest (this package has no DOM-mounting harness).
 */
import { rankCommands } from './command-score';

export type PaletteSection = 'app' | 'ship' | 'action';

export interface PaletteItem {
  /** Stable id, used for aria-activedescendant + recents. */
  id: string;
  /** Visible label (sentence case — never uppercase-mono). */
  label: string;
  /** Optional secondary line. */
  hint?: string;
  /** Which group this falls under. */
  section: PaletteSection;
  /** Fuzzy-match aliases folded into scoring. */
  keywords?: string[];
  /** Navigation target. Mutually-exclusive-ish with `action`. */
  href?: string;
  /** Named imperative action the host resolves (e.g. 'new-drop', 'ask-ai'). */
  action?: string;
}

export interface PaletteGroup {
  section: PaletteSection;
  label: string;
  items: PaletteItem[];
}

export interface PaletteView {
  /** The single best match, pinned above the groups. Null on empty query. */
  topResult: PaletteItem | null;
  /** Grouped remaining results (top result excluded). */
  groups: PaletteGroup[];
  /** Flat, in-render-order list — the index space for ↑/↓ + activedescendant. */
  flat: PaletteItem[];
  /** True when nothing matched and only the Ask-AI fallback is present. */
  isNoMatch: boolean;
  /** True when the query is empty (recents + suggested state). */
  isEmptyQuery: boolean;
}

const SECTION_ORDER: PaletteSection[] = ['app', 'ship', 'action'];
const SECTION_LABELS: Record<PaletteSection, string> = {
  app: 'Apps',
  ship: 'Ship',
  action: 'Actions',
};

/** Build the Ask-AI fallback row for a given query. Never null. */
export function askAiItem(query: string): PaletteItem {
  const q = query.trim();
  return {
    id: 'ask-ai',
    label: q ? `Ask AI: "${q}"` : 'Ask AI',
    section: 'action',
    action: 'ask-ai',
    keywords: ['ai', 'assistant', 'ask'],
  };
}

/**
 * Compute the full view for the palette given the catalogue, the live query,
 * and the recents (used only for the empty-query state).
 *
 * Empty query → recents first (deletable, marked by id) then suggested actions.
 * Non-empty   → fuzzy-rank everything, pin the top result, group the rest, and
 *               ALWAYS append an Ask-AI row so the palette never dead-ends.
 */
export function buildPaletteView(args: {
  items: readonly PaletteItem[];
  query: string;
  recents?: readonly PaletteItem[];
  suggested?: readonly PaletteItem[];
}): PaletteView {
  const query = args.query.trim();

  if (query.length === 0) {
    const recents = (args.recents ?? []).slice();
    const suggested = (args.suggested ?? []).slice();
    const flat = [...recents, ...suggested];
    const groups: PaletteGroup[] = [];
    if (recents.length) groups.push({ section: 'action', label: 'Recent', items: recents });
    if (suggested.length) groups.push({ section: 'action', label: 'Suggested', items: suggested });
    return {
      topResult: null,
      groups,
      flat,
      isNoMatch: false,
      isEmptyQuery: true,
    };
  }

  const ranked = rankCommands(
    args.items,
    (item) => `${item.label} ${item.hint ?? ''}`.trim(),
    query,
    { getKeywords: (item) => item.keywords },
  );

  const askAi = askAiItem(query);

  if (ranked.length === 0) {
    return {
      topResult: null,
      groups: [{ section: 'action', label: SECTION_LABELS.action, items: [askAi] }],
      flat: [askAi],
      isNoMatch: true,
      isEmptyQuery: false,
    };
  }

  const [topResult, ...rest] = ranked;

  // Group the remainder by section in a stable, canonical order, then append
  // the Ask-AI fallback into the Actions group so it's always reachable.
  const grouped = new Map<PaletteSection, PaletteItem[]>();
  for (const item of rest) {
    const bucket = grouped.get(item.section) ?? [];
    bucket.push(item);
    grouped.set(item.section, bucket);
  }
  const actionBucket = grouped.get('action') ?? [];
  actionBucket.push(askAi);
  grouped.set('action', actionBucket);

  const groups: PaletteGroup[] = [];
  for (const section of SECTION_ORDER) {
    const items = grouped.get(section);
    if (items && items.length) {
      groups.push({ section, label: SECTION_LABELS[section], items });
    }
  }

  const flat = [topResult, ...groups.flatMap((g) => g.items)];

  return {
    topResult,
    groups,
    flat,
    isNoMatch: false,
    isEmptyQuery: false,
  };
}

/** Move the active index by `delta` with wrap-around over [0, length). */
export function moveActiveIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

/** Default suggested actions when no app catalogue is wired in yet. */
export function defaultSuggestedActions(): PaletteItem[] {
  return [
    { id: 'new-drop', label: 'Ship something', hint: 'Publish a link', section: 'action', action: 'new-drop', keywords: ['ship', 'publish', 'share', 'create'] },
    { id: 'browse-apps', label: 'Browse apps', hint: 'Open the apps catalogue', section: 'action', href: '/apps', keywords: ['apps', 'catalogue'] },
    { id: 'your-shipments', label: 'Your shipped items', hint: 'Manage published items', section: 'action', href: '/ship', keywords: ['ship', 'manage', 'library'] },
    { id: 'ask-ai', label: 'Ask AI', section: 'action', action: 'ask-ai', keywords: ['ai', 'assistant'] },
  ];
}
