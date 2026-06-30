import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { vaultOverview } from '$server/admin/vault-overview';
import type { VaultOverview } from '$server/admin/vault-overview';

export const load: PageServerLoad = async (event) => {
  await requireAdmin(event);
  const db = event.platform?.env.DB;
  if (!db) {
    return { status: 'unavailable' as const, overview: null as VaultOverview | null };
  }
  try {
    const overview = await vaultOverview(db);
    return { status: 'ready' as const, overview };
  } catch {
    return { status: 'unavailable' as const, overview: null as VaultOverview | null };
  }
};
