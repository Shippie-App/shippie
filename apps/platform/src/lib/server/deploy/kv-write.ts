/**
 * KV writes — direct binding access to platform.env.CACHE.
 *
 * Replaces apps/web/lib/deploy/kv.ts which used @shippie/cf-storage's
 * CfKv over HTTPS. The key shapes are unchanged:
 *
 *   apps:{slug}:meta     — runtime metadata read by the Worker on every request
 *   apps:{slug}:active   — version pointer, atomic-flip-last for swap-coherence
 *   apps:{slug}:csp      — CSP header string
 *   apps:{slug}:wrap     — wrap-mode upstream URL + csp_mode
 *
 * The wrapper rewriter (Phase 5) reads these same keys via direct binding
 * access, so the contract is preserved.
 */
import type { KVNamespace } from '@cloudflare/workers-types';
import type { ShippieJsonLite } from './manifest';
import type { RouteMode } from './route-mode';

export interface AppMeta {
  slug: string;
  name: string;
  tagline?: string | null;
  description?: string | null;
  category?: string | null;
  type: string;
  theme_color: string;
  background_color: string;
  icon?: string;
  presentation?: ShippieJsonLite['presentation'];
  version: number;
  visibility_scope: string;
  organization_id?: string;
  permissions?: ShippieJsonLite['permissions'];
  data?: ShippieJsonLite['data'];
  backend_type?: string | null;
  backend_url?: string | null;
  allowed_connect_domains?: string[];
  connection_guard?: unknown;
  workflow_probes?: string[];
  routing?: {
    mode: RouteMode;
  };
  pwa_readiness?: {
    status: string;
    reasons: string[];
    checked_at: number;
  };
  runtime_release?: string;
  runtime_channel?: string;
  shippie_core_release?: string;
  deploy_finalizer_version?: string;
}

export async function writeAppMeta(
  kv: KVNamespace,
  slug: string,
  meta: AppMeta,
): Promise<void> {
  await kv.put(`apps:${slug}:meta`, JSON.stringify(meta));
}

export async function readAppMeta(
  kv: KVNamespace,
  slug: string,
): Promise<AppMeta | null> {
  const raw = await kv.get(`apps:${slug}:meta`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AppMeta;
  } catch {
    return null;
  }
}

/**
 * Patch a subset of fields in the meta row. Used by visibility flips, etc.
 *
 * Returns false (without writing) when no meta blob exists — an app that
 * has never deployed has nothing to patch, and fabricating a partial blob
 * here would hand the wrapper a meta row missing name/version/permissions.
 */
export async function patchAppMeta(
  kv: KVNamespace,
  slug: string,
  patch: Partial<AppMeta>,
): Promise<boolean> {
  const existing = await kv.get(`apps:${slug}:meta`);
  if (!existing) return false;
  let current: Record<string, unknown>;
  try {
    current = JSON.parse(existing) as Record<string, unknown>;
  } catch {
    // Corrupt meta blob: don't throw (the caller would 500 and roll back an
    // otherwise-correct D1 change). Treat as un-patchable, like a missing blob.
    return false;
  }
  await kv.put(`apps:${slug}:meta`, JSON.stringify(mergeAppMetaPatch(current, patch)));
  return true;
}

function mergeAppMetaPatch(current: Record<string, unknown>, patch: Partial<AppMeta>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...current, ...patch };
  if (isRecord(current.presentation) && isRecord(patch.presentation)) {
    next.presentation = {
      ...current.presentation,
      ...patch.presentation,
      ...(isRecord(current.presentation.share) || isRecord(patch.presentation.share)
        ? {
            share: {
              ...(isRecord(current.presentation.share) ? current.presentation.share : {}),
              ...(isRecord(patch.presentation.share) ? patch.presentation.share : {}),
            },
          }
        : {}),
    };
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function writeActivePointer(
  kv: KVNamespace,
  slug: string,
  version: number,
): Promise<void> {
  await kv.put(`apps:${slug}:active`, String(version));
}

export async function writeCspHeader(
  kv: KVNamespace,
  slug: string,
  header: string,
): Promise<void> {
  await kv.put(`apps:${slug}:csp`, header);
}

/**
 * Suspension flag — `apps:{slug}:suspended`. Deliberately a SEPARATE key
 * from :meta so deploy writers (pipeline/wrap/callback) and the
 * reconcile-kv cron — all of which rewrite the whole :meta blob — can
 * never clear it. Presence = suspended; the value carries the reason.
 * Reads are presence-based (no JSON.parse) so a corrupt/empty value fails
 * closed (treated as suspended), which is the safe default for a kill switch.
 */
export async function writeSuspension(
  kv: KVNamespace,
  slug: string,
  reason: string | null,
): Promise<void> {
  await kv.put(`apps:${slug}:suspended`, reason ?? 'suspended');
}

export async function clearSuspension(kv: KVNamespace, slug: string): Promise<void> {
  await kv.delete(`apps:${slug}:suspended`);
}

export async function readSuspension(
  kv: KVNamespace,
  slug: string,
): Promise<{ suspended: boolean; reason: string | null }> {
  const raw = await kv.get(`apps:${slug}:suspended`);
  if (raw === null || raw === undefined) return { suspended: false, reason: null };
  return { suspended: true, reason: raw === '' ? null : raw };
}

export interface WrapMeta {
  upstream_url: string;
  csp_mode: 'lenient' | 'strict';
}

export async function writeWrapMeta(
  kv: KVNamespace,
  slug: string,
  meta: WrapMeta,
): Promise<void> {
  await kv.put(`apps:${slug}:wrap`, JSON.stringify(meta));
}

/**
 * Deploy-time AppProfile from @shippie/analyse. Stored under
 * `apps:{slug}:profile` for the maker dashboard's Enhancements tab and
 * the wrapper's PWA manifest synth (smart-defaults reads it).
 *
 * 30-day TTL — every successful deploy rewrites it; expiry guards against
 * orphan profiles for slugs the maker no longer owns.
 *
 * Typed as `unknown` here to avoid pulling @shippie/analyse types into
 * this Worker module; callers pass an `AppProfile` and the dashboard's
 * loader casts on read.
 */
export async function writeAppProfile(
  kv: KVNamespace,
  slug: string,
  profile: unknown,
): Promise<void> {
  await kv.put(`apps:${slug}:profile`, JSON.stringify(profile), {
    expirationTtl: 60 * 60 * 24 * 30,
  });
}

export async function readAppProfile(
  kv: KVNamespace,
  slug: string,
): Promise<unknown | null> {
  const raw = await kv.get(`apps:${slug}:profile`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * App Kinds profile (docs/app-kinds.md). Stored under
 * `apps:{slug}:kind-profile` alongside the existing AppProfile blob.
 *
 * Same TTL pattern as writeAppProfile — 30 days, refreshed on every
 * successful deploy.
 */
export async function writeAppKindProfile(
  kv: KVNamespace,
  slug: string,
  profile: unknown,
): Promise<void> {
  await kv.put(`apps:${slug}:kind-profile`, JSON.stringify(profile), {
    expirationTtl: 60 * 60 * 24 * 30,
  });
}

export async function readAppKindProfile(
  kv: KVNamespace,
  slug: string,
): Promise<unknown | null> {
  const raw = await kv.get(`apps:${slug}:kind-profile`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * KV-backed read/write of the maker's overridden shippie.json edited via
 * the Enhancements tab. Separate from the deploy-time manifest — the next
 * deploy picks this up. Stored under `apps:{slug}:shippie-json`.
 */
export async function readShippieJsonOverride(
  kv: KVNamespace,
  slug: string,
): Promise<Record<string, unknown> | null> {
  const raw = await kv.get(`apps:${slug}:shippie-json`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function writeShippieJsonOverride(
  kv: KVNamespace,
  slug: string,
  json: Record<string, unknown>,
): Promise<void> {
  await kv.put(`apps:${slug}:shippie-json`, JSON.stringify(json));
}

export async function clearShippieJsonOverride(
  kv: KVNamespace,
  slug: string,
): Promise<void> {
  await kv.delete(`apps:${slug}:shippie-json`);
}
