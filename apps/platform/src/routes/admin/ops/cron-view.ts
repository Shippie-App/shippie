/**
 * /admin/ops — cron observability reducer (pure, unit-tested).
 *
 * `runCron()` persists one `cron_runs` row per handler invocation (status
 * running→success|failed, timing, error, items_processed). This module turns a
 * flat list of those rows into the per-handler health view the Ops page renders
 * — last run / status / duration / error / items, a 24h success-fail tally, and
 * a cross-handler recent-failures log. It is a SIBLING of the route file (not a
 * route export) so SvelteKit's build accepts it and vitest can drive it without
 * the loader machinery.
 *
 * The handler→cron registry below mirrors the dispatcher in
 * `lib/server/cron/index.ts`. Keep them in sync when a handler is added/moved.
 */

/** One persisted cron_runs row (camelCase, as Drizzle returns it). */
export interface CronRunRecord {
  id: string;
  cronString: string;
  handler: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  errorMessage: string | null;
  itemsProcessed: number | null;
}

/** Static spec for a registered handler: its schedule + any cadence caveat. */
export interface CronHandlerSpec {
  handler: string;
  cronString: string;
  cadenceLabel: string;
  /** A human note when the wall-clock cadence differs from the cron tick. */
  note?: string;
}

export interface CronHandlerSummary extends CronHandlerSpec {
  /** False when no row has ever been recorded for this handler. */
  hasRun: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  /** finished_at − started_at of the most recent run, in ms; null if unfinished. */
  lastDurationMs: number | null;
  lastError: string | null;
  lastItemsProcessed: number | null;
  successes24h: number;
  failures24h: number;
}

export interface CronFailureRow {
  id: string;
  handler: string;
  cronString: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
}

export interface CronOpsView {
  handlers: CronHandlerSummary[];
  recentFailures: CronFailureRow[];
  /** Newest startedAt across all rows, or null when the table is empty. */
  lastActivityAt: string | null;
  totalRunsConsidered: number;
}

const EVERY_5_MIN = '*/5 * * * *';
const HOURLY = '0 * * * *';
const DAILY_4AM = '0 4 * * *';

/**
 * Registered handlers, in dispatch order. Mirrors handleScheduled() in
 * lib/server/cron/index.ts. cannonIngest carries the cadence caveat: it is
 * INVOKED on every 5-minute tick, but its news generation (summarise/verify)
 * is gated to ~25 minutes via NEWS_CADENCE_MS in cannon-ingest.ts.
 */
export const CRON_HANDLER_SPECS: CronHandlerSpec[] = [
  { handler: 'reconcileKv', cronString: EVERY_5_MIN, cadenceLabel: 'every 5 min' },
  {
    handler: 'cannonIngest',
    cronString: EVERY_5_MIN,
    cadenceLabel: 'every 5 min',
    note: 'Invoked every 5 min; news generation cadence-gated to ~25 min (NEWS_CADENCE_MS). Fixtures/match-live still update every tick.',
  },
  { handler: 'reapTrials', cronString: HOURLY, cadenceLabel: 'hourly' },
  { handler: 'rollups', cronString: HOURLY, cadenceLabel: 'hourly' },
  { handler: 'purgeExpired', cronString: HOURLY, cadenceLabel: 'hourly' },
  { handler: 'retention', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
  { handler: 'capabilityBadges', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
  { handler: 'kindRollup', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
  { handler: 'opsMaintenance', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
  { handler: 'pruneStorage', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
  { handler: 'cannonRetention', cronString: DAILY_4AM, cadenceLabel: 'daily · 04:00 UTC' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_FAILURE_LIMIT = 20;

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function durationMs(row: CronRunRecord): number | null {
  const start = parseMs(row.startedAt);
  const end = parseMs(row.finishedAt);
  if (start === null || end === null) return null;
  const d = end - start;
  return d >= 0 ? d : null;
}

/**
 * Build the Ops view from raw cron_runs rows. Deterministic and order-stable;
 * `nowMs` defines the 24h tally window. Handlers in the registry that have never
 * run are still listed (hasRun=false) so a silent/never-fired cron is visible.
 * Any handler present in the rows but absent from the registry is appended, so
 * an out-of-sync registry never hides real runs.
 */
export function buildCronOpsView(rows: CronRunRecord[], nowMs: number): CronOpsView {
  const byHandler = new Map<string, CronRunRecord[]>();
  for (const row of rows) {
    const bucket = byHandler.get(row.handler);
    if (bucket) bucket.push(row);
    else byHandler.set(row.handler, [row]);
  }

  const cutoff = nowMs - DAY_MS;

  const summarise = (spec: CronHandlerSpec): CronHandlerSummary => {
    const runs = (byHandler.get(spec.handler) ?? [])
      .slice()
      .sort((a, b) => (parseMs(b.startedAt) ?? 0) - (parseMs(a.startedAt) ?? 0));
    const last = runs[0] ?? null;
    let successes24h = 0;
    let failures24h = 0;
    for (const r of runs) {
      const start = parseMs(r.startedAt);
      if (start === null || start < cutoff) continue;
      if (r.status === 'success') successes24h++;
      else if (r.status === 'failed') failures24h++;
    }
    return {
      ...spec,
      hasRun: last !== null,
      lastRunAt: last?.startedAt ?? null,
      lastStatus: last?.status ?? null,
      lastDurationMs: last ? durationMs(last) : null,
      lastError: last?.errorMessage ?? null,
      lastItemsProcessed: last?.itemsProcessed ?? null,
      successes24h,
      failures24h,
    };
  };

  const handlers = CRON_HANDLER_SPECS.map(summarise);

  // Surface any unregistered handler that actually ran, so the registry drifting
  // out of sync with the dispatcher never silently drops a real cron from view.
  const known = new Set(CRON_HANDLER_SPECS.map((s) => s.handler));
  for (const [handler, runs] of byHandler) {
    if (known.has(handler)) continue;
    const cronString = runs[0]?.cronString ?? '(unknown)';
    handlers.push(summarise({ handler, cronString, cadenceLabel: cronString, note: 'Not in the dispatcher registry — verify it is still wired.' }));
  }

  const recentFailures: CronFailureRow[] = rows
    .filter((r) => r.status === 'failed')
    .slice()
    .sort((a, b) => (parseMs(b.startedAt) ?? 0) - (parseMs(a.startedAt) ?? 0))
    .slice(0, RECENT_FAILURE_LIMIT)
    .map((r) => ({
      id: r.id,
      handler: r.handler,
      cronString: r.cronString,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      durationMs: durationMs(r),
      errorMessage: r.errorMessage,
    }));

  const lastActivityAt = rows.reduce<string | null>((acc, r) => {
    const ms = parseMs(r.startedAt);
    if (ms === null) return acc;
    if (acc === null || ms > (parseMs(acc) ?? 0)) return r.startedAt;
    return acc;
  }, null);

  return { handlers, recentFailures, lastActivityAt, totalRunsConsidered: rows.length };
}
