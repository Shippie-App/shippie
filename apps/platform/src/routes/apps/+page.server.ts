import { load as loadAppsHome } from '../dock/+page.server';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const data = await loadAppsHome(event as never);
  return data as never;
};
