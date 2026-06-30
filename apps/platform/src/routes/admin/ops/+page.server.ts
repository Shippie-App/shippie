/**
 * /admin/ops — cron / scheduled-job health.
 *
 * Read-only. Loads recent `cron_runs` rows and reduces them (in the sibling
 * cron-view.ts) into per-handler health + a recent-failures log. Table-missing
 * safe: if D1 is unbound or the query fails, the page renders an unavailable
 * state rather than 500ing.
 */
import { desc } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { getDrizzleClient, schema } from '$server/db/client';
import { buildCronOpsView, type CronOpsView, type CronRunRecord } from './cron-view';

export const load: PageServerLoad = async (event) => {
  await requireAdmin(event);
  const dbBinding = event.platform?.env.DB;
  if (!dbBinding) {
    return { status: 'unavailable' as const, view: null as CronOpsView | null };
  }
  try {
    const db = getDrizzleClient(dbBinding);
    const rows = await db
      .select()
      .from(schema.cronRuns)
      .orderBy(desc(schema.cronRuns.startedAt))
      .limit(1000);
    const view = buildCronOpsView(rows as CronRunRecord[], Date.now());
    return { status: 'ready' as const, view };
  } catch {
    return { status: 'unavailable' as const, view: null as CronOpsView | null };
  }
};
