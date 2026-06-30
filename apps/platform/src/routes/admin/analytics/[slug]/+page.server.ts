import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { appAnalytics, emptyAppAnalytics } from '$server/analytics/drilldown';
import { appVisitorInsight, emptyVisitorInsight } from '$server/analytics/visitors';

type AppRow = {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  visibilityScope: string | null;
};

export const load: PageServerLoad = async (event) => {
  await requireAdmin(event);
  const slug = event.params.slug;
  const db = event.platform?.env.DB;

  if (!db) {
    return {
      status: 'unavailable' as const,
      slug,
      app: null,
      rangeDays: 30,
      analytics: emptyAppAnalytics(),
      visitors: emptyVisitorInsight(),
    };
  }

  const app = await db
    .prepare(
      `SELECT id, slug, name, category, visibility_scope AS visibilityScope FROM apps WHERE slug = ? LIMIT 1`,
    )
    .bind(slug)
    .first<AppRow>();

  if (!app) {
    throw error(404, 'App not found');
  }

  const analytics = await appAnalytics({ db, appId: app.id, rangeDays: 30 });
  const visitors = await appVisitorInsight({ db, appId: app.id, rangeDays: 30 });

  return {
    status: 'ready' as const,
    slug,
    app: {
      slug: app.slug,
      name: app.name,
      category: app.category ?? 'app',
      visibilityScope: app.visibilityScope ?? 'public',
    },
    rangeDays: 30,
    analytics,
    visitors,
  };
};
