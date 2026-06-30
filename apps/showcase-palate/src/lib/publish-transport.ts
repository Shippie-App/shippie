// palate. — publish / discover TRANSPORT boundary (Wave 3)
//
// A typed seam between the publish/discover UI and wherever published recipes
// actually live. The UI only ever talks to a `RecipePublishTransport`, so the
// device-local store can be swapped for a moderated Shippie server API later
// WITHOUT any UI change — see `resolveRecipePublishTransport`.
//
// IMPORTANT: this module is side-effect-free at import time. It never reads or
// writes storage, and never constructs a default transport, at module top
// level — only inside method bodies / when a transport is explicitly created.
// That keeps it safe to import into pure-logic test graphs.

import type { PublishedRecipe, LeaderboardSort } from './publish.ts';
import { scorePublished } from './publish.ts';

/**
 * The single boundary the publish/discover UI depends on. A device-local impl
 * ships in Wave 1/3; a moderated server impl slots in for Wave 2 with the same
 * shape, so no screen has to change.
 */
export interface RecipePublishTransport {
  /** Share a sanitized recipe. `location` is honest about where it landed. */
  publish(p: PublishedRecipe): Promise<{ ok: boolean; location: 'local' | 'server' }>;
  /** List shared recipes, already ordered by the requested leaderboard sort. */
  list(sort: LeaderboardSort): Promise<PublishedRecipe[]>;
  /** Record that a discovered recipe was imported (bumps the server import_count,
   *  idempotently per device). Optional — local transport no-ops. Never throws. */
  recordImport?(p: PublishedRecipe): Promise<void>;
}

/** Minimal injectable key/value storage (so tests don't depend on real localStorage). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage key for device-local published recipes. Versioned, own namespace. */
export const PUBLISHED_STORAGE_KEY = 'shippie.palate.published.v1';

/** Resolve the browser localStorage if present; null in non-browser/test contexts. */
function resolveBrowserStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage as unknown as KeyValueStorage;
  } catch {
    /* access can throw in sandboxed contexts — treat as unavailable */
  }
  return null;
}

/**
 * Device-local transport: published recipes persist in localStorage under
 * `PUBLISHED_STORAGE_KEY`. Honest `location: 'local'` — nothing leaves the
 * device. `list` returns rows already sorted via `scorePublished`.
 *
 * Storage is injectable (default: browser localStorage) so it can be unit
 * tested with an in-memory store, mirroring `store.test.ts`.
 */
export class LocalRecipePublishTransport implements RecipePublishTransport {
  private readonly storage: KeyValueStorage | null;
  private readonly key: string;

  constructor(storage?: KeyValueStorage, key: string = PUBLISHED_STORAGE_KEY) {
    // Resolve the browser store lazily here (not at module load).
    this.storage = storage ?? resolveBrowserStorage();
    this.key = key;
  }

  private read(): PublishedRecipe[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PublishedRecipe[]) : [];
    } catch {
      return [];
    }
  }

  private write(rows: PublishedRecipe[]): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(rows));
      return true;
    } catch {
      // QuotaExceededError or similar — surface honestly as ok:false, never throw.
      return false;
    }
  }

  async publish(p: PublishedRecipe): Promise<{ ok: boolean; location: 'local' | 'server' }> {
    const rows = this.read();
    // Replace-by-id (re-publishing the same payload id is idempotent), newest last.
    const next = [...rows.filter((r) => r.id !== p.id), p];
    const ok = this.write(next);
    return { ok, location: 'local' };
  }

  async list(sort: LeaderboardSort): Promise<PublishedRecipe[]> {
    return scorePublished(this.read(), sort);
  }
}

/** localStorage key for this device's anonymous publish identity (no PII). */
export const ANON_KEY_STORAGE = 'shippie.palate.publish.anon.v1';

/**
 * Stable anonymous key — generated once, persisted. Never PII; only groups a
 * device's own shares (for author-only delete) + dedups its imports. Mirrors
 * the coffee-share client identity.
 */
export function getPublishAnonKey(storage: KeyValueStorage | null = resolveBrowserStorage()): string {
  try {
    const existing = storage?.getItem(ANON_KEY_STORAGE);
    if (existing) return existing;
    const key =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    storage?.setItem(ANON_KEY_STORAGE, key);
    return key;
  } catch {
    return `ephemeral-${Date.now().toString(36)}`;
  }
}

/**
 * Moderated Shippie server transport — talks to /api/apps/palate/* (the
 * Coffee-Share-style write-path: anon identity, rate-limit, abuse reports,
 * auto-hide, /admin moderation). Used inside the Shippie container, where the
 * showcase iframe is same-origin with the platform. Never throws — any network
 * failure degrades to an honest empty/false result.
 *
 * The server feed orders by recency / import_count; the richer leaderboard
 * sorts (cooked/rated) are LOCAL metrics, so `list` re-applies `scorePublished`
 * over the fetched rows (server cook/rating are 0).
 */
export class ServerRecipePublishTransport implements RecipePublishTransport {
  async publish(p: PublishedRecipe): Promise<{ ok: boolean; location: 'local' | 'server' }> {
    try {
      const res = await fetch('/api/apps/palate/share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          anonKey: getPublishAnonKey(),
          ...(p.authorDisplayName && p.authorDisplayName !== 'anonymous' ? { handle: p.authorDisplayName } : {}),
          kind: 'recipe',
          clientId: p.sourceVersionId,
          title: p.title,
          payload: JSON.stringify(p),
          tags: p.tags.join(','),
          servings: p.servings,
        }),
      });
      return { ok: res.ok, location: 'server' };
    } catch {
      return { ok: false, location: 'server' };
    }
  }

  async list(sort: LeaderboardSort): Promise<PublishedRecipe[]> {
    try {
      const serverSort = sort === 'most-remixed' ? 'imported' : 'newest';
      const res = await fetch(`/api/apps/palate/explore?sort=${serverSort}`);
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: { id: string; payload: string; import_count?: number }[] };
      const rows: PublishedRecipe[] = (data.items ?? []).flatMap((it) => {
        try {
          const pub = JSON.parse(it.payload) as PublishedRecipe;
          // Use the SERVER share id as the row id so recordImport can reference
          // it; importing re-ids everything locally anyway.
          return [{ ...pub, id: it.id, importCount: it.import_count ?? pub.importCount }];
        } catch {
          return [];
        }
      });
      return scorePublished(rows, sort);
    } catch {
      return [];
    }
  }

  async recordImport(p: PublishedRecipe): Promise<void> {
    try {
      await fetch('/api/apps/palate/share/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ anonKey: getPublishAnonKey(), shareId: p.id }),
      });
    } catch {
      /* best-effort — import still succeeds locally */
    }
  }
}

/**
 * Resolve the active transport. Inside the Shippie container the showcase runs
 * in an iframe same-origin with the platform, so the moderated /api/apps/palate
 * endpoints are reachable → use the server transport. Standalone (top-level
 * window / dev) those routes 404, so use the honest device-local transport.
 */
export function resolveRecipePublishTransport(): RecipePublishTransport {
  try {
    if (typeof window !== 'undefined' && window.parent !== window) {
      return new ServerRecipePublishTransport();
    }
  } catch {
    /* cross-origin parent access can throw — treat as standalone */
  }
  return new LocalRecipePublishTransport();
}

/**
 * A few safe, hand-authored example recipes for the Discover surface so it is
 * never empty on a fresh device. Pure — fixed ids (`seed_*`) + timestamps, no
 * private fields, only publish-safe constraint kinds. Merge with the local
 * transport's rows and re-sort via `scorePublished`.
 */
export function seededDiscoverExamples(): PublishedRecipe[] {
  return [
    {
      id: 'seed_weeknight_dal',
      sourceRecipeId: 'seed_weeknight_dal',
      sourceVersionId: 'seed_weeknight_dal_v1',
      title: 'Weeknight Red Lentil Dal',
      servings: 4,
      ingredients: [
        { id: 'sd1', name: 'red lentils', qty: 250, unit: 'g', sortOrder: 0 },
        { id: 'sd2', name: 'onion, diced', qty: 1, unit: 'piece', sortOrder: 1 },
        { id: 'sd3', name: 'garlic, minced', qty: 3, unit: 'piece', sortOrder: 2 },
        { id: 'sd4', name: 'ground cumin', qty: 2, unit: 'tsp', sortOrder: 3 },
        { id: 'sd5', name: 'turmeric', qty: 1, unit: 'tsp', sortOrder: 4 },
        { id: 'sd6', name: 'vegetable stock', qty: 750, unit: 'ml', sortOrder: 5 },
      ],
      steps: [
        { id: 'ss1', text: 'Soften the onion and garlic in oil until translucent.', sortOrder: 0 },
        { id: 'ss2', text: 'Stir in cumin and turmeric for thirty seconds.', sortOrder: 1, timerSeconds: 30 },
        { id: 'ss3', text: 'Add lentils and stock, simmer until collapsed.', sortOrder: 2, timerSeconds: 1200 },
        { id: 'ss4', text: 'Season and finish with a squeeze of lemon.', sortOrder: 3 },
      ],
      tags: ['vegan', 'weeknight', 'one-pot'],
      constraints: [
        { kind: 'diet', value: 'vegan' },
        { kind: 'time', value: '30 min' },
        { kind: 'cuisine', value: 'indian' },
      ],
      lineageSummary: { depth: 1, remixCount: 0 },
      authorDisplayName: 'palate kitchen',
      ratingStats: { sum: 47, count: 11, avg: 47 / 11 },
      cookCount: 38,
      importCount: 12,
      notes: [],
      createdAt: 1_717_200_000_000,
      updatedAt: 1_717_200_000_000,
    },
    {
      id: 'seed_olive_oil_cake',
      sourceRecipeId: 'seed_olive_oil_cake',
      sourceVersionId: 'seed_olive_oil_cake_v1',
      title: 'Bright Olive Oil Cake',
      servings: 8,
      ingredients: [
        { id: 'oc1', name: 'plain flour', qty: 200, unit: 'g', sortOrder: 0 },
        { id: 'oc2', name: 'caster sugar', qty: 200, unit: 'g', sortOrder: 1 },
        { id: 'oc3', name: 'extra-virgin olive oil', qty: 180, unit: 'ml', sortOrder: 2 },
        { id: 'oc4', name: 'eggs', qty: 3, unit: 'piece', sortOrder: 3 },
        { id: 'oc5', name: 'orange zest', qty: 1, unit: 'piece', sortOrder: 4 },
      ],
      steps: [
        { id: 'os1', text: 'Whisk eggs and sugar until pale and thick.', sortOrder: 0 },
        { id: 'os2', text: 'Stream in the olive oil, then fold in flour and zest.', sortOrder: 1 },
        { id: 'os3', text: 'Bake at 180° until a skewer comes out clean.', sortOrder: 2, timerSeconds: 2400 },
      ],
      tags: ['dessert', 'citrus'],
      constraints: [
        { kind: 'cuisine', value: 'italian' },
        { kind: 'servings', value: 8 },
      ],
      lineageSummary: { depth: 2, remixCount: 1 },
      authorDisplayName: 'palate kitchen',
      ratingStats: { sum: 23, count: 5, avg: 23 / 5 },
      cookCount: 14,
      importCount: 21,
      notes: [],
      createdAt: 1_717_100_000_000,
      updatedAt: 1_717_100_000_000,
    },
  ];
}
