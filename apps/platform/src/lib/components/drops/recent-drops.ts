// Pure slice logic for the /drops "Recent" peek, kept out of the component so
// it's unit-testable. Filters to live drops, newest-first, capped at two.

export type RecentDropRow = {
  id: string;
  title?: string | null;
  url?: string;
  expiresAt?: string;
  createdAt?: string;
  state: string;
};

const RECENT_LIMIT = 2;

export function recentSlice<T extends RecentDropRow>(drops: readonly T[]): T[] {
  return drops
    .filter((drop) => drop.state === 'live')
    .slice()
    .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''))
    .slice(0, RECENT_LIMIT);
}
