import { describe, expect, it } from 'vitest';
import {
  buildCronOpsView,
  CRON_HANDLER_SPECS,
  type CronRunRecord,
} from './cron-view';

const NOW = Date.parse('2026-06-26T12:00:00Z');
const MIN = 60_000;
const HOUR = 3_600_000;

function run(over: Partial<CronRunRecord> = {}): CronRunRecord {
  return {
    id: crypto.randomUUID(),
    cronString: '*/5 * * * *',
    handler: 'cannonIngest',
    startedAt: new Date(NOW - MIN).toISOString(),
    finishedAt: new Date(NOW - MIN + 800).toISOString(),
    status: 'success',
    errorMessage: null,
    itemsProcessed: 3,
    ...over,
  };
}

describe('buildCronOpsView', () => {
  it('lists every registered handler even with no rows (never-run is visible)', () => {
    const view = buildCronOpsView([], NOW);
    expect(view.handlers).toHaveLength(CRON_HANDLER_SPECS.length);
    expect(view.handlers.every((h) => h.hasRun === false)).toBe(true);
    expect(view.handlers.every((h) => h.lastStatus === null)).toBe(true);
    expect(view.recentFailures).toHaveLength(0);
    expect(view.lastActivityAt).toBeNull();
  });

  it('surfaces the cannonIngest cadence note from the registry', () => {
    const cannon = CRON_HANDLER_SPECS.find((s) => s.handler === 'cannonIngest');
    expect(cannon?.note).toMatch(/25 min/);
    expect(cannon?.note).toMatch(/NEWS_CADENCE_MS/);
    expect(cannon?.cadenceLabel).toBe('every 5 min');
  });

  it('reports the latest run, duration, and items for a handler', () => {
    const rows: CronRunRecord[] = [
      run({ handler: 'rollups', cronString: '0 * * * *', startedAt: new Date(NOW - 3 * HOUR).toISOString(), finishedAt: new Date(NOW - 3 * HOUR + 500).toISOString(), itemsProcessed: 7 }),
      run({ handler: 'rollups', cronString: '0 * * * *', startedAt: new Date(NOW - 30 * MIN).toISOString(), finishedAt: new Date(NOW - 30 * MIN + 1200).toISOString(), itemsProcessed: 12, status: 'success' }),
    ];
    const view = buildCronOpsView(rows, NOW);
    const rollups = view.handlers.find((h) => h.handler === 'rollups')!;
    expect(rollups.hasRun).toBe(true);
    expect(rollups.lastDurationMs).toBe(1200);
    expect(rollups.lastItemsProcessed).toBe(12); // latest run, not the older one
    expect(rollups.lastStatus).toBe('success');
  });

  it('tallies 24h successes/failures and excludes older rows', () => {
    const rows: CronRunRecord[] = [
      run({ handler: 'reapTrials', status: 'success', startedAt: new Date(NOW - 2 * HOUR).toISOString() }),
      run({ handler: 'reapTrials', status: 'failed', startedAt: new Date(NOW - 4 * HOUR).toISOString(), errorMessage: 'boom' }),
      run({ handler: 'reapTrials', status: 'success', startedAt: new Date(NOW - 26 * HOUR).toISOString() }), // outside 24h
    ];
    const view = buildCronOpsView(rows, NOW);
    const reap = view.handlers.find((h) => h.handler === 'reapTrials')!;
    expect(reap.successes24h).toBe(1);
    expect(reap.failures24h).toBe(1);
  });

  it('collects recent failures newest-first, capped at 20, with the last error on the handler', () => {
    const rows: CronRunRecord[] = [];
    for (let i = 0; i < 25; i++) {
      rows.push(run({ handler: 'pruneStorage', cronString: '0 4 * * *', status: 'failed', startedAt: new Date(NOW - i * HOUR).toISOString(), finishedAt: null, errorMessage: `fail-${i}` }));
    }
    const view = buildCronOpsView(rows, NOW);
    expect(view.recentFailures).toHaveLength(20);
    expect(view.recentFailures[0].errorMessage).toBe('fail-0'); // newest first
    const prune = view.handlers.find((h) => h.handler === 'pruneStorage')!;
    expect(prune.lastStatus).toBe('failed');
    expect(prune.lastError).toBe('fail-0');
    expect(prune.lastDurationMs).toBeNull(); // unfinished → no duration
  });

  it('appends an unregistered handler that actually ran so it is never hidden', () => {
    const rows: CronRunRecord[] = [run({ handler: 'ghostHandler', cronString: '0 0 * * *', status: 'success' })];
    const view = buildCronOpsView(rows, NOW);
    const ghost = view.handlers.find((h) => h.handler === 'ghostHandler');
    expect(ghost).toBeDefined();
    expect(ghost?.hasRun).toBe(true);
    expect(ghost?.note).toMatch(/registry/i);
  });

  it('reports lastActivityAt as the newest startedAt across all rows', () => {
    const rows: CronRunRecord[] = [
      run({ handler: 'reconcileKv', startedAt: new Date(NOW - 5 * MIN).toISOString() }),
      run({ handler: 'cannonIngest', startedAt: new Date(NOW - MIN).toISOString() }),
    ];
    const view = buildCronOpsView(rows, NOW);
    expect(view.lastActivityAt).toBe(new Date(NOW - MIN).toISOString());
    expect(view.totalRunsConsidered).toBe(2);
  });
});
