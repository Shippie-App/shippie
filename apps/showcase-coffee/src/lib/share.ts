// lot. share layer — opt-in, anonymous sharing of bags/recipes/scores to the
// Explore surface. All network calls are wrapped so failures are calm no-ops:
// they return {ok:false, offline:true} and NEVER throw or block the local UX.
//
// Local-first integrity is preserved: toggling a share intent persists locally
// regardless of network; the network call is best-effort.

import type { Bag, CupScore, Recipe } from '../types.ts';

// ─── Types ────────────────────────────────────────────────────
export type ShareKind = 'bag' | 'recipe' | 'score';

export interface SharePayload {
  kind: ShareKind;
  clientId: string;
  title: string;
  process?: string;
  origin?: string;
  payload: Record<string, unknown>;
}

export interface ExploreFilters {
  process?: string;
  origin?: string;
  q?: string;
  kind?: ShareKind;
  cursor?: string;
}

export interface ShareCard {
  id: string;
  kind: ShareKind;
  title: string;
  handle?: string;
  process?: string;
  origin?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExploreResult {
  items: ShareCard[];
  nextCursor?: string;
}

type ShareSuccess = { ok: true; id: string };
type Offline = { ok: false; offline: true };
type UnshareSuccess = { ok: true };

// ─── Storage keys ─────────────────────────────────────────────
const KEY_ANON = 'shippie.coffee.share.key';
const KEY_HANDLE = 'shippie.coffee.share.handle';

// ─── API base URL ─────────────────────────────────────────────
function apiBase(): string {
  try {
    const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
    return env?.VITE_SHARE_URL ?? 'https://shippie.app';
  } catch {
    return 'https://shippie.app';
  }
}

// ─── Identity ─────────────────────────────────────────────────
/**
 * Stable anonymous key — generated once and persisted to localStorage.
 * Never contains PII; used only to group a user's own shares for deletion.
 */
export function getAnonKey(): string {
  try {
    const stored = localStorage.getItem(KEY_ANON);
    if (stored) return stored;
    const key =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(KEY_ANON, key);
    return key;
  } catch {
    // If localStorage is unavailable, return an ephemeral key; shares won't
    // persist across sessions but the app still works.
    return `ephemeral-${Date.now().toString(36)}`;
  }
}

/** User-chosen display handle (optional, user-set). */
export function getHandle(): string | undefined {
  try {
    return localStorage.getItem(KEY_HANDLE) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Persist a display handle. Trims whitespace, capped at 32 chars. */
export function setHandle(handle: string): void {
  try {
    localStorage.setItem(KEY_HANDLE, handle.trim().slice(0, 32));
  } catch {
    /* best-effort */
  }
}

// ─── Payload builder ──────────────────────────────────────────
/**
 * Build a bounded, PII-free share payload from a local item.
 * Only public-domain fields are included; personal notes, barcodes,
 * source URLs, and any other user-private fields are excluded.
 */
export function buildSharePayload(kind: ShareKind, item: Bag | Recipe | CupScore): SharePayload {
  if (kind === 'bag') {
    const bag = item as Bag;
    return {
      kind: 'bag',
      clientId: bag.id,
      title: bag.name,
      process: bag.process,
      origin: bag.originCountry,
      payload: {
        roaster: bag.roasterName,
        variety: bag.variety,
        roastLevel: bag.roastLevel,
        region: bag.originRegion,
      },
    };
  }

  if (kind === 'recipe') {
    const recipe = item as Recipe & { clicks?: number };
    return {
      kind: 'recipe',
      clientId: recipe.id,
      title: `${recipe.method} recipe`,
      payload: {
        method: recipe.method,
        dose: recipe.dose,
        yield: recipe.yield,
        ratio: recipe.ratio,
        grindSetting: recipe.grindSetting,
        waterTemp: recipe.waterTemp,
        totalTime: recipe.totalTime,
        // clicks is optional (Task 7 adds it to the Recipe type)
        ...(recipe.clicks !== undefined ? { clicks: recipe.clicks } : {}),
        // Cap steps to avoid oversized payloads
        steps: recipe.steps.slice(0, 10),
      },
    };
  }

  // kind === 'score'
  const score = item as CupScore;
  return {
    kind: 'score',
    clientId: score.id,
    title: 'Cup score',
    payload: {
      brightness: score.brightness,
      body: score.body,
      sweetness: score.sweetness,
      complexity: score.complexity,
      clean: score.clean,
      tasteNotes: (score.tasteNotes ?? []).slice(0, 20),
    },
  };
}

// ─── URL builder ──────────────────────────────────────────────
/** Build the explore endpoint URL, dropping any undefined filters. */
export function exploreUrl(filters: ExploreFilters): string {
  const base = `${apiBase()}/api/apps/coffee/explore`;
  const params = new URLSearchParams();
  if (filters.process) params.set('process', filters.process);
  if (filters.origin) params.set('origin', filters.origin);
  if (filters.q) params.set('q', filters.q);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.cursor) params.set('cursor', filters.cursor);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

// ─── Network (all wrapped — failures are calm no-ops) ─────────
/**
 * Share an item to Explore.
 * Returns {ok:true, id} on success, {ok:false, offline:true} on any failure.
 * Never throws.
 */
export async function shareItem(
  kind: ShareKind,
  item: Bag | Recipe | CupScore,
): Promise<ShareSuccess | Offline> {
  try {
    const anonKey = getAnonKey();
    const handle = getHandle();
    const sharePayload = buildSharePayload(kind, item);
    const res = await fetch(`${apiBase()}/api/apps/coffee/share`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ anonKey, ...(handle ? { handle } : {}), ...sharePayload }),
    });
    if (!res.ok) return { ok: false, offline: true };
    const data = (await res.json()) as { ok: boolean; id: string };
    return { ok: true, id: data.id };
  } catch {
    return { ok: false, offline: true };
  }
}

/**
 * Remove a previously shared item.
 * Returns {ok:true} on success, {ok:false, offline:true} on any failure.
 * Never throws.
 */
export async function unshareItem(
  kind: ShareKind,
  clientId: string,
): Promise<UnshareSuccess | Offline> {
  try {
    const anonKey = getAnonKey();
    const res = await fetch(`${apiBase()}/api/apps/coffee/share`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ anonKey, kind, clientId }),
    });
    if (!res.ok) return { ok: false, offline: true };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}

/**
 * Fetch the Explore feed with optional filters.
 * Returns an ExploreResult on success, {ok:false, offline:true} on any failure.
 * Never throws.
 */
export async function fetchExplore(filters: ExploreFilters): Promise<ExploreResult | Offline> {
  try {
    const res = await fetch(exploreUrl(filters));
    if (!res.ok) return { ok: false, offline: true };
    return (await res.json()) as ExploreResult;
  } catch {
    return { ok: false, offline: true };
  }
}

/**
 * Report a shared item (e.g. spam, inappropriate content).
 * Returns {ok:true} on success, {ok:false, offline:true} on any failure.
 * Never throws.
 */
export async function reportShare(
  shareId: string,
  reason: string,
): Promise<UnshareSuccess | Offline> {
  try {
    const anonKey = getAnonKey();
    const res = await fetch(`${apiBase()}/api/apps/coffee/share/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shareId, anonKey, reason }),
    });
    if (!res.ok) return { ok: false, offline: true };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}
