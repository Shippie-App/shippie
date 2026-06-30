import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { aiCostOverview } from '$server/admin/ai-cost-overview';
import type { AiCostOverview } from '$server/admin/ai-cost-overview';

export const load: PageServerLoad = async (event) => {
  await requireAdmin(event);
  const db = event.platform?.env.DB;
  if (!db) {
    return { status: 'unavailable' as const, overview: null as AiCostOverview | null };
  }
  try {
    const overview = await aiCostOverview(db);
    return { status: 'ready' as const, overview };
  } catch {
    return { status: 'unavailable' as const, overview: null as AiCostOverview | null };
  }
};
