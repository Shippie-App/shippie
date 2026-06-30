// apps/platform/src/lib/drops/local-app-drops.ts
import type { AppDropResult } from './app-drop-submit';

export type LocalAppDrop = AppDropResult & { title: string; createdAt: string };

export const APP_DROPS_KEY = 'shippie:app-drops:v1';

function resolveStore(store?: Storage): Storage | null {
  if (store) return store;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function listLocalAppDrops(store?: Storage): LocalAppDrop[] {
  const s = resolveStore(store);
  if (!s) return [];
  try {
    const raw = s.getItem(APP_DROPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...parsed]
      .filter((d) => d && typeof d.slug === 'string')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  } catch { return []; }
}

function write(list: LocalAppDrop[], store?: Storage): LocalAppDrop[] {
  const s = resolveStore(store);
  if (s) { try { s.setItem(APP_DROPS_KEY, JSON.stringify(list)); } catch { /* quota/SSR best-effort */ } }
  return list;
}

export function addLocalAppDrop(drop: LocalAppDrop, store?: Storage): LocalAppDrop[] {
  const without = listLocalAppDrops(store).filter((d) => d.slug !== drop.slug);
  return write([drop, ...without].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), store);
}

export function removeLocalAppDrop(slug: string, store?: Storage): LocalAppDrop[] {
  return write(listLocalAppDrops(store).filter((d) => d.slug !== slug), store);
}

export function isAppDropExpired(drop: LocalAppDrop, now: number = Date.now()): boolean {
  const t = Date.parse(drop.expiresAt);
  return Number.isFinite(t) && t <= now;
}

/**
 * Remove drops whose expiry is before `cutoff` (default: now). Pass a PAST
 * cutoff (e.g. now - 7d) to keep recently-expired rows visible for re-drop;
 * only long-dead entries get pruned so the list doesn't grow forever.
 */
export function pruneExpiredAppDrops(store?: Storage, cutoff: number = Date.now()): LocalAppDrop[] {
  return write(listLocalAppDrops(store).filter((d) => !isAppDropExpired(d, cutoff)), store);
}
