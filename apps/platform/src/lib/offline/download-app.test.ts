import { afterEach, describe, expect, test, vi } from 'vitest';
import { describeOfflineHealth, withPromiseTimeout } from './download-app';

afterEach(() => {
  vi.useRealTimers();
});

describe('offline health labels', () => {
  test('only calls an offline copy ready when saved or cache-confirmed', () => {
    expect(describeOfflineHealth({ slug: 'palate', state: 'saved', done: 0, total: 0 }).label).toBe('Ready offline');
	    expect(describeOfflineHealth({ slug: 'palate', state: 'partial', done: 0, total: 12 }, { online: true })).toMatchObject({
	      state: 'needs_refresh',
	      label: 'Saved with limits',
	      actionable: true,
	      detail: 'Some files need refresh. Tap to refresh.',
	    });
	  });

	  test('explains external files that made an offline save partial', () => {
	    expect(
	      describeOfflineHealth({
	        slug: 'demo',
	        state: 'partial',
	        done: 5,
	        total: 6,
	        failedUrls: ['https://fonts.example.com/font.woff2'],
	      }, { online: true }),
	    ).toMatchObject({
	      label: 'Saved with limits',
	      detail: 'External files were not saved. Tap to refresh.',
	    });
	  });

  test('downgrades repairable misses when the browser is offline', () => {
	    expect(describeOfflineHealth({ slug: 'palate', state: 'evicted', done: 0, total: 0 }, { online: false })).toMatchObject({
	      state: 'needs_connection',
	      label: 'Saved with limits',
	      actionable: false,
	    });
  });

  test('distinguishes automatic repair from first-time save', () => {
    expect(
      describeOfflineHealth({
        slug: 'chiwit',
        state: 'downloading',
        phase: 'downloading',
        done: 4,
        total: 10,
        repairing: true,
      }),
    ).toMatchObject({
      state: 'repairing',
      label: 'Repairing offline copy',
      detail: '4/10 files verified',
    });

    expect(
      describeOfflineHealth({
        slug: 'chiwit',
        state: 'downloading',
        phase: 'downloading',
        done: 0,
        total: 0,
        repairing: true,
      }).detail,
    ).toBe('Refreshing this saved copy.');
  });

  test('times out service-worker readiness instead of leaving saving state stuck', async () => {
    vi.useFakeTimers();
    const pending = new Promise<string>(() => {});
    const result = withPromiseTimeout(pending, 10, 'ready');
    const assertion = expect(result).rejects.toThrow('sw_timeout_ready');

    await vi.advanceTimersByTimeAsync(10);

    await assertion;
  });
});
