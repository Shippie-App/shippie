/**
 * Cloudflare scheduled-event dispatcher.
 *
 * The Worker entry's `scheduled()` handler delegates here. Each cron string
 * routes to one or more idempotent handlers. Errors are logged but don't
 * abort the dispatch — the runtime will fire the next cron on schedule.
 *
 * Cloudflare scheduled triggers:
 *
 *   *\/5 * * * *   reconcile-kv + cannon-ingest
 *   0 * * * *     reap-trials + rollups (both fire on the hour)
 *   0 4 * * *     retention (daily 4am UTC)
 */
import type { ScheduledController } from '@cloudflare/workers-types';
import { reconcileKv } from './reconcile-kv';
import { reapTrials } from './reap-trials';
import { rollups } from './rollups';
import { retention } from './retention';
import { capabilityBadges } from './capability-badges';
import { kindRollup } from './kind-rollup';
import { runCron } from './run';
import { opsMaintenance } from './ops-maintenance';
import { cannonIngest } from './cannon-ingest';
import { cannonRetention } from './cannon-retention';
import { purgeExpired } from './purge-expired';
import { pruneStorage } from './prune-storage';

export interface CronEnv {
  DB: import('@cloudflare/workers-types').D1Database;
  CACHE: import('@cloudflare/workers-types').KVNamespace;
  APPS?: import('@cloudflare/workers-types').R2Bucket;
}

/**
 * Handler injection for tests. Production passes nothing and the real
 * handlers fire. Tests pass spies so the dispatcher can be exercised
 * without spinning up D1/KV. Each field is optional so tests can override
 * a subset.
 */
export interface CronHandlers {
  reconcileKv?: (env: CronEnv) => Promise<unknown>;
  reapTrials?: (env: CronEnv) => Promise<unknown>;
  rollups?: (env: CronEnv) => Promise<unknown>;
  retention?: (env: CronEnv) => Promise<unknown>;
  capabilityBadges?: (env: CronEnv) => Promise<unknown>;
  kindRollup?: (env: CronEnv) => Promise<unknown>;
  opsMaintenance?: (env: CronEnv) => Promise<unknown>;
  cannonIngest?: (env: CronEnv) => Promise<unknown>;
  cannonRetention?: (env: CronEnv) => Promise<unknown>;
  purgeExpired?: (env: CronEnv) => Promise<unknown>;
  pruneStorage?: (env: CronEnv) => Promise<unknown>;
}

export async function handleScheduled(
  controller: ScheduledController,
  env: CronEnv,
  handlers: CronHandlers = {},
): Promise<void> {
  const cron = controller.cron;
  const h = {
    reconcileKv: handlers.reconcileKv ?? reconcileKv,
    reapTrials: handlers.reapTrials ?? reapTrials,
    rollups: handlers.rollups ?? rollups,
    retention: handlers.retention ?? retention,
    capabilityBadges: handlers.capabilityBadges ?? capabilityBadges,
    kindRollup: handlers.kindRollup ?? kindRollup,
    opsMaintenance: handlers.opsMaintenance ?? opsMaintenance,
    cannonIngest: handlers.cannonIngest ?? cannonIngest,
    cannonRetention: handlers.cannonRetention ?? cannonRetention,
    purgeExpired: handlers.purgeExpired ?? purgeExpired,
    pruneStorage: handlers.pruneStorage ?? pruneStorage,
  };
  console.log(`[cron] firing cron='${cron}' scheduled_time=${controller.scheduledTime}`);

  try {
    switch (cron) {
      case '*/5 * * * *': {
        // KV reconcile + Cannon season ingest share the 5-minute tick.
        const settled = await Promise.allSettled([
          runCron(env, { cronString: cron, handler: 'reconcileKv', run: h.reconcileKv }),
          runCron(env, { cronString: cron, handler: 'cannonIngest', run: h.cannonIngest }),
        ]);
        for (const r of settled) {
          if (r.status === 'rejected') {
            console.error('[cron] 5-minute handler rejected', r.reason);
          }
        }
        return;
      }
      case '0 * * * *': {
        // Both reap-trials and rollups fire on the hour.
        const settled = await Promise.allSettled([
          runCron(env, { cronString: cron, handler: 'reapTrials', run: h.reapTrials }),
          runCron(env, { cronString: cron, handler: 'rollups', run: h.rollups }),
          runCron(env, { cronString: cron, handler: 'purgeExpired', run: h.purgeExpired }),
        ]);
        for (const r of settled) {
          if (r.status === 'rejected') {
            console.error('[cron] hourly handler rejected', r.reason);
          }
        }
        return;
      }
      case '0 4 * * *': {
        // Daily 4am: retention sweep + capability-badges rollup + kind rollup.
        const settled = await Promise.allSettled([
          runCron(env, { cronString: cron, handler: 'retention', run: h.retention }),
          runCron(env, { cronString: cron, handler: 'capabilityBadges', run: h.capabilityBadges }),
          runCron(env, { cronString: cron, handler: 'kindRollup', run: h.kindRollup }),
          runCron(env, { cronString: cron, handler: 'opsMaintenance', run: h.opsMaintenance }),
          runCron(env, { cronString: cron, handler: 'pruneStorage', run: h.pruneStorage }),
          runCron(env, { cronString: cron, handler: 'cannonRetention', run: h.cannonRetention }),
        ]);
        for (const r of settled) {
          if (r.status === 'rejected') {
            console.error('[cron] daily 4am handler rejected', r.reason);
          }
        }
        return;
      }
      default: {
        console.warn(`[cron] unknown cron string '${cron}' — no handler matched`);
      }
    }
  } catch (err) {
    console.error(`[cron] dispatcher error for '${cron}':`, err);
  }
}
