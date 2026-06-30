import type { PageServerLoad } from './$types';
import { loadContainerPageData } from '$server/container-page-data';
import { curatedApps } from '$lib/container/state';
import { getDrizzleClient } from '$server/db/client';
import { curationOverrides } from '$server/db/queries/apps';
import { listAccountDock, type AccountDockState } from '$server/dock/account-dock';
import type { CurationOverride } from '$lib/launcher';

/** Account-scoped saved tools for the signed-in user (cross-device dock). */
async function accountDock(
  platform: App.Platform | undefined,
  userId: string | null,
): Promise<AccountDockState | null> {
  if (!platform?.env.DB || !userId) return null;
  try {
    return await listAccountDock(getDrizzleClient(platform.env.DB), userId);
  } catch {
    // Table absent on a stale DB / query error — dock stays local-only.
    return null;
  }
}

/**
 * Live D1 curation state as serialisable entries — `load` can't return
 * a Map. The drawer rebuilds the Map client-side and feeds it to
 * `mergeCatalog`, so admin visibility changes reach the dock without a
 * redeploy (same overlay `/apps` applies server-side).
 */
async function curationOverrideEntries(
  platform: App.Platform | undefined,
): Promise<[string, CurationOverride][] | undefined> {
  if (!platform?.env.DB) return undefined;
  try {
    const db = getDrizzleClient(platform.env.DB);
    const overrides = await curationOverrides(db, curatedApps.map((app) => app.slug));
    return [...overrides.entries()];
  } catch {
    // Baked manifest is the fallback truth when D1 is unreachable.
    return undefined;
  }
}

export const load: PageServerLoad = async ({ platform, url, locals, request, setHeaders, depends }) => {
  depends('app:apps');
  // The container is the PWA shell. Never edge/browser-cache the HTML:
  // a stale shell can point at a stale chunk graph and strand the user
  // on the generic SvelteKit error screen after a deploy.
  setHeaders({ 'cache-control': 'no-store' });
  const [pageData, curationOverrideEntriesList, accountDockState] = await Promise.all([
    loadContainerPageData({
      platform,
      url,
      userId: locals.user?.id ?? null,
      userEmail: locals.user?.email ?? null,
      request,
    }),
    curationOverrideEntries(platform),
    accountDock(platform, locals.user?.id ?? null),
  ]);
  return {
    ...pageData,
    curationOverrideEntries: curationOverrideEntriesList,
    accountDock: accountDockState,
    user: locals.user
      ? {
          email: locals.user.email,
          username: locals.user.username,
          displayName: locals.user.displayName,
          isAdmin: locals.user.isAdmin,
          // Phase 3a: forward is_anonymous so the dock can build the correct
          // shell backup controller (null DockAdapter for anonymous users).
          // Cast is a forward-compat shim: Phase 1 will add isAnonymous to
          // AppUser directly; until then we read it defensively.
          isAnonymous: Boolean(
            (locals.user as { isAnonymous?: boolean }).isAnonymous ?? false,
          ),
        }
      : null,
  };
};
