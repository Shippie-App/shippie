/**
 * /admin/safety — the single "is anything malicious happening?" view.
 *
 * Read-only aggregation across every abuse signal Shippie records (drop/app
 * reports, moderation feedback, scan-blocked + suspended drops, suspended /
 * archived apps, persisted CSP violations). METADATA ONLY — see
 * `$server/safety/aggregate`. Mutations (suspend/dismiss) live on the existing
 * /admin/drops, /admin/reports and /admin/moderation pages; this view links
 * out to them rather than duplicating the enforcement path.
 */
import type { PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { recentSignals, safetySummary, type SafetySignal, type SafetySummary } from '$server/safety/aggregate';

export type AdminSafetyData = {
  summary: SafetySummary;
  signals: SafetySignal[];
  unavailable?: string;
};

const EMPTY: SafetySummary = {
  openDropReports: 0,
  openAppReports: 0,
  openFeedback: 0,
  scanBlockedDrops: 0,
  suspendedDrops: 0,
  suspendedApps: 0,
  archivedApps: 0,
  cspViolations24h: 0,
  cspViolations7d: 0,
};

export const load: PageServerLoad = async (event): Promise<AdminSafetyData> => {
  await requireAdmin(event);
  const db = event.platform?.env.DB;
  if (!db) {
    return { summary: EMPTY, signals: [], unavailable: 'database unavailable' };
  }

  const [summary, signals] = await Promise.all([
    safetySummary({ db }),
    recentSignals({ db, limit: 60 }),
  ]);

  return { summary, signals };
};
