import { and, desc, eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { curatedAppsBySurface } from '$lib/container/state';
import { normalizeCategory } from '$lib/curation/schema';
import { isFirstPartyShowcase } from '$lib/showcase-slugs';
import type { AppKind, PublicKindStatus } from '$lib/types/app-kind';
import { getDrizzleClient, schema } from '$server/db/client';
import { browsePublic } from '$server/db/queries/apps';
import { toUserFeedbackView } from '$lib/feedback/history';
import { listUserDrops } from '$server/drops/service';

const CATALOG_LIMIT = 120;
type ShippieDataMode = 'device-only' | 'signed-in' | 'phrase-sync';

/** Compact, metadata-only drop row for the holistic "Your drops" panel on /you. */
export interface YouDropRow {
  id: string;
  title: string | null;
  privacy: 'shareable' | 'sealed';
  state: 'live' | 'expired' | 'deleted' | 'suspended' | 'missing';
  url: string;
  totalBytes: number;
  fileCount: number;
  expiresAt: string;
  updatedAt: string;
  /** True when this drop is a "collecting" drop (bound to a sealed collection). */
  collecting: boolean;
  /** The bound collection id, when collecting (else null). */
  collectionId: string | null;
  /** Metadata-only COUNT of sealed responses — never the blobs themselves. */
  responseCount: number;
  /** Total stored versions for this drop (for the version-history expander). */
  versionCount: number;
  /** Highest version number minted. */
  latestVersion: number;
  /** Currently-served version number. */
  activeVersion: number;
}

/**
 * Owner-scoped collection bindings for a set of drops: for each collecting
 * drop, its collection id + a submission COUNT. Content-blind — only COUNTs the
 * `collection_submissions` table, never selects a blob. Returns a map keyed by
 * drop id.
 */
async function collectBindingsFor(
  db: import('@cloudflare/workers-types').D1Database,
  dropIds: string[],
): Promise<Map<string, { collectionId: string; responseCount: number }>> {
  const out = new Map<string, { collectionId: string; responseCount: number }>();
  if (dropIds.length === 0) return out;
  const placeholders = dropIds.map(() => '?').join(',');
  const result = await db
    .prepare(
      `SELECT d.id AS drop_id, d.collection_id AS collection_id,
              (SELECT COUNT(*) FROM collection_submissions s WHERE s.collection_id = d.collection_id) AS response_count
       FROM drops d
       WHERE d.id IN (${placeholders}) AND d.collection_id IS NOT NULL`,
    )
    .bind(...dropIds)
    .all<{ drop_id: string; collection_id: string; response_count: number }>();
  for (const row of result.results ?? []) {
    out.set(row.drop_id, {
      collectionId: row.collection_id,
      responseCount: Number(row.response_count ?? 0),
    });
  }
  return out;
}

function fallbackApps() {
  return [...curatedAppsBySurface('featured'), ...curatedAppsBySurface('arcade')].map((app) => ({
    id: app.id,
    slug: app.slug,
    name: app.name,
    tagline: app.description,
    description: app.description,
    type: 'app',
    category: normalizeCategory(app.category),
    iconUrl: null,
    themeColor: app.accent,
    upvoteCount: 0,
    installCount: 0,
    compatibilityScore: 100,
    currentDetectedKind: app.appKind,
    currentPublicKindStatus: 'confirmed',
    kind: app.appKind as AppKind,
    kindStatus: 'confirmed' as PublicKindStatus,
    firstPartySigned: true,
  }));
}

const isAppKind = (value: string | null): value is AppKind =>
  value === 'local' || value === 'connected' || value === 'cloud';

export const load: PageServerLoad = async ({ parent, platform, url, setHeaders }) => {
  setHeaders({ 'cache-control': 'no-store' });

  const { user } = await parent();
  const bundled = fallbackApps();

  if (!platform?.env.DB) {
    return {
      apps: bundled,
      user,
      dataMode: user ? 'signed-in' as ShippieDataMode : 'device-only' as ShippieDataMode,
      makerApps: [],
      myFeedback: [],
      drops: [] as YouDropRow[],
    };
  }

  const db = getDrizzleClient(platform.env.DB);
  const publicOrigin = platform.env.PUBLIC_ORIGIN ?? url.origin;

  try {
    const [publicRows, makerApps, myFeedbackRows, dropRows, accountRow] = await Promise.all([
      browsePublic(db, { limit: CATALOG_LIMIT, offset: 0 }),
      user
        ? db
            .select({
              id: schema.apps.id,
              slug: schema.apps.slug,
              name: schema.apps.name,
              tagline: schema.apps.tagline,
              category: schema.apps.category,
              themeColor: schema.apps.themeColor,
              latestDeployStatus: schema.apps.latestDeployStatus,
              visibilityScope: schema.apps.visibilityScope,
              surface: schema.apps.surface,
              updatedAt: schema.apps.updatedAt,
            })
            .from(schema.apps)
            .where(and(eq(schema.apps.makerId, user.id), eq(schema.apps.isArchived, false)))
            .orderBy(desc(schema.apps.updatedAt))
        : Promise.resolve([]),
      user
        ? db
            .select({
              id: schema.feedbackItems.id,
              appSlug: schema.apps.slug,
              appName: schema.apps.name,
              type: schema.feedbackItems.type,
              title: schema.feedbackItems.title,
              body: schema.feedbackItems.body,
              status: schema.feedbackItems.status,
              makerReply: schema.feedbackItems.makerReply,
              makerReplyAt: schema.feedbackItems.makerReplyAt,
              createdAt: schema.feedbackItems.createdAt,
            })
            .from(schema.feedbackItems)
            .innerJoin(schema.apps, eq(schema.apps.id, schema.feedbackItems.appId))
            .where(eq(schema.feedbackItems.userId, user.id))
            .orderBy(desc(schema.feedbackItems.createdAt))
            .limit(30)
        : Promise.resolve([]),
      // Owner-scoped: listUserDrops filters by owner_user_id, so a signed-in
      // user only ever sees their own drops — never another user's. Returns []
      // when there is no user.
      user
        ? listUserDrops({ db: platform.env.DB, ownerUserId: user.id, publicOrigin, limit: 24 }).catch(() => [])
        : Promise.resolve([]),
      user
        ? (async () => {
            try {
              return await platform.env.DB
                .prepare('SELECT vault_account_id, recovery_account_id FROM users WHERE id = ?')
                .bind(user.id)
                .first<{ vault_account_id: string | null; recovery_account_id: string | null }>();
            } catch {
              return null;
            }
          })()
        : Promise.resolve(null),
    ]);
    const dataMode: ShippieDataMode = !user
      ? 'device-only'
      : accountRow?.vault_account_id || accountRow?.recovery_account_id
        ? 'phrase-sync'
        : 'signed-in';

    const seen = new Set(publicRows.map((app) => app.slug));
    const apps = [
      ...publicRows.map((app) => ({
        ...app,
        kind: isAppKind(app.currentDetectedKind) ? app.currentDetectedKind : null,
        kindStatus: (app.currentPublicKindStatus ?? null) as PublicKindStatus | null,
        firstPartySigned: isFirstPartyShowcase(app.slug),
      })),
      ...bundled.filter((app) => !seen.has(app.slug)),
    ];

    const bindings = await collectBindingsFor(
      platform.env.DB,
      dropRows.map((d) => d.id),
    ).catch(() => new Map<string, { collectionId: string; responseCount: number }>());

    const drops: YouDropRow[] = dropRows.map((drop) => {
      const binding = bindings.get(drop.id);
      return {
        id: drop.id,
        title: drop.title,
        privacy: drop.privacy,
        state: drop.state,
        url: drop.url,
        totalBytes: drop.totalBytes,
        fileCount: drop.fileCount,
        expiresAt: drop.expiresAt,
        updatedAt: drop.updatedAt,
        collecting: Boolean(binding),
        collectionId: binding?.collectionId ?? null,
        responseCount: binding?.responseCount ?? 0,
        versionCount: drop.versionCount,
        latestVersion: drop.latestVersion,
        activeVersion: drop.activeVersion,
      };
    });

    return {
      apps,
      user,
      dataMode,
      makerApps,
      myFeedback: myFeedbackRows.map(toUserFeedbackView),
      drops,
    };
  } catch {
    return {
      apps: bundled,
      user,
      dataMode: user ? 'signed-in' as ShippieDataMode : 'device-only' as ShippieDataMode,
      makerApps: [],
      myFeedback: [],
      drops: [] as YouDropRow[],
    };
  }
};
