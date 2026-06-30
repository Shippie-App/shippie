import type { PageServerLoad } from './$types';
import { listUserDrops } from '$server/drops/service';
import { getDrizzleClient, schema } from '$server/db/client';
import { loadReservedSlugs } from '$server/deploy/reserved-slugs';
import { REMIX_ENABLED } from '$server/flags';
import { remixHandoffForSlug } from '$server/remix/handoff';
import { eq } from 'drizzle-orm';

export type DropPageRow = {
  id: string;
  title: string | null;
  privacy: 'shareable' | 'sealed';
  source: 'api' | 'mcp' | 'cli' | 'web';
  state: 'live' | 'expired' | 'deleted' | 'suspended' | 'missing';
  url: string;
  entryPath: string;
  dropMode: 'preview' | 'live';
  entryKind: string;
  totalBytes: number;
  fileCount: number;
  scanStatus: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  suspendedAt: string | null;
  versionCount: number;
  latestVersion: number;
  activeVersion: number;
};

export type ShipIntent = {
  initialTab: 'drop' | 'app';
  appInitialSlug: string;
  appRemixFrom: string | null;
  appContext: string | null;
};

const ANON_LIMITS = {
  mode: 'anonymous',
  hour: 5,
  day: 10,
  maxTtlHours: 24,
} as const;

const ACCOUNT_LIMITS = {
  mode: 'signed_in',
  hour: 30,
  day: 100,
  // Signed-in users can keep a Drop up to 400 days (MAX_AUTHED_TTL_HOURS = 9600h).
  // The server still clamps via clampTtl; the UI now exposes this full range.
  maxTtlHours: 9600,
} as const;

export const load: PageServerLoad = async ({ parent, platform, url, setHeaders }) => {
  const { user } = await parent();
  setHeaders({ 'cache-control': 'no-store' });
  const intent = await shipIntent({ url, platform, userId: user?.id ?? null });

  if (!platform?.env.DB || !user) {
    return {
      user,
      accountDrops: [] as DropPageRow[],
      limits: user ? ACCOUNT_LIMITS : ANON_LIMITS,
      unavailable: platform?.env.DB ? null : 'ship unavailable in this local shell',
      intent,
    };
  }

  const drops = await listUserDrops({
    db: platform.env.DB,
    ownerUserId: user.id,
    publicOrigin: platform.env.PUBLIC_ORIGIN ?? url.origin,
  });

  return {
    user,
    accountDrops: drops.map((drop) => ({
      id: drop.id,
      title: drop.title,
      privacy: drop.privacy,
      source: drop.source,
      state: drop.state,
      url: drop.url,
      entryPath: drop.entryPath,
      dropMode: drop.dropMode,
      entryKind: drop.entryKind,
      totalBytes: drop.totalBytes,
      fileCount: drop.fileCount,
      scanStatus: drop.scanStatus,
      expiresAt: drop.expiresAt,
      createdAt: drop.createdAt,
      updatedAt: drop.updatedAt,
      deletedAt: drop.deletedAt,
      suspendedAt: drop.suspendedAt,
      versionCount: drop.versionCount,
      latestVersion: drop.latestVersion,
      activeVersion: drop.activeVersion,
    })),
    limits: ACCOUNT_LIMITS,
    unavailable: null,
    intent,
  };
};

async function shipIntent({
  url,
  platform,
  userId,
}: {
  url: URL;
  platform: App.Platform | undefined;
  userId: string | null;
}): Promise<ShipIntent> {
  const params = url.searchParams;
  const requestedApp =
    params.get('type') === 'app' ||
    params.get('new') === 'app' ||
    params.has('update') ||
    params.has('slug') ||
    params.has('remix');
  const updateSlug = params.get('update')?.trim() || params.get('slug')?.trim() || null;
  // Remix disabled → ignore any `?remix=` param so the ship form never enters
  // remix mode and no remix lineage is attached on deploy. See $server/flags.
  const remixSlug = REMIX_ENABLED ? params.get('remix')?.trim() || null : null;
  const fallbackSlug = updateSlug || (remixSlug ? `${remixSlug}-remix` : 'recipes');
  const base: ShipIntent = {
    initialTab: requestedApp ? 'app' : 'drop',
    appInitialSlug: fallbackSlug,
    appRemixFrom: remixSlug,
    appContext: null,
  };

  if (!platform?.env.DB) return base;
  const db = getDrizzleClient(platform.env.DB);

  if (remixSlug) {
    const remix = await remixHandoffForSlug(db, remixSlug, {
      reservedSlugs: await loadReservedSlugs(platform.env.DB),
    });
    if (remix.ok) {
      return {
        initialTab: 'app',
        appInitialSlug: remix.remix.targetSlug,
        appRemixFrom: remix.remix.slug,
        appContext: `Remix ${remix.remix.name}`,
      };
    }
    return {
      ...base,
      appContext: remix.reason,
    };
  }

  if (updateSlug && userId) {
    const [owned] = await db
      .select({ slug: schema.apps.slug, name: schema.apps.name, makerId: schema.apps.makerId })
      .from(schema.apps)
      .where(eq(schema.apps.slug, updateSlug))
      .limit(1);
    if (owned && owned.makerId === userId) {
      return {
        initialTab: 'app',
        appInitialSlug: owned.slug,
        appRemixFrom: null,
        appContext: `Ship new version of ${owned.name}`,
      };
    }
  }

  return base;
}
