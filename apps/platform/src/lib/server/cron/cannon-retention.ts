import type { CronEnv } from './index';

const DAY_MS = 86_400_000;
const ARCHIVED_TAKE_RETENTION_MS = 90 * DAY_MS;
const REMOVED_TAKE_RETENTION_MS = 14 * DAY_MS;

export interface CannonRetentionResult {
  archivedCutoff: number;
  removedCutoff: number;
}

export async function cannonRetention(env: CronEnv, nowMs = Date.now()): Promise<CannonRetentionResult> {
  const archivedCutoff = nowMs - ARCHIVED_TAKE_RETENTION_MS;
  const removedCutoff = nowMs - REMOVED_TAKE_RETENTION_MS;

  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM cannon_votes WHERE take_id IN (SELECT id FROM cannon_takes WHERE archived_at IS NOT NULL AND archived_at < ?1)",
    ).bind(archivedCutoff),
    env.DB.prepare(
      "DELETE FROM cannon_reports WHERE take_id IN (SELECT id FROM cannon_takes WHERE archived_at IS NOT NULL AND archived_at < ?1)",
    ).bind(archivedCutoff),
    env.DB.prepare(
      'DELETE FROM cannon_takes WHERE archived_at IS NOT NULL AND archived_at < ?1',
    ).bind(archivedCutoff),
    env.DB.prepare(
      "DELETE FROM cannon_votes WHERE take_id IN (SELECT id FROM cannon_takes WHERE status = 'removed' AND created_at < ?1)",
    ).bind(removedCutoff),
    env.DB.prepare(
      "DELETE FROM cannon_reports WHERE take_id IN (SELECT id FROM cannon_takes WHERE status = 'removed' AND created_at < ?1)",
    ).bind(removedCutoff),
    env.DB.prepare(
      "DELETE FROM cannon_takes WHERE status = 'removed' AND created_at < ?1",
    ).bind(removedCutoff),
  ]);

  return { archivedCutoff, removedCutoff };
}
