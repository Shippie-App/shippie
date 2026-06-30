import { get } from 'svelte/store';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AppDownloadProgress } from '$lib/offline/download-app';
import { cachedSlugs, ensureAppOffline, offlineStatuses } from './cached-slugs';

const mocks = vi.hoisted(() => ({
  clearOfflineApps: vi.fn(),
  downloadApp: vi.fn(),
  getAppStatus: vi.fn(),
  listSavedAppDetails: vi.fn(),
  removeApp: vi.fn(),
}));

vi.mock('$lib/offline/download-app', () => ({
  clearOfflineApps: mocks.clearOfflineApps,
  downloadApp: mocks.downloadApp,
  getAppStatus: mocks.getAppStatus,
  listSavedAppDetails: mocks.listSavedAppDetails,
  removeApp: mocks.removeApp,
}));

const saved = (slug: string): AppDownloadProgress => ({
  slug,
  state: 'saved',
  phase: 'sealed',
  done: 1,
  total: 1,
});

afterEach(() => {
  cachedSlugs.set(new Set());
  offlineStatuses.set({});
  vi.clearAllMocks();
});

describe('cached-slugs save contract', () => {
  test('verifies a cached slug with the service worker before trusting it', async () => {
    cachedSlugs.set(new Set(['palate']));
    offlineStatuses.set({ palate: saved('palate') });
    mocks.getAppStatus.mockResolvedValueOnce(saved('palate'));

    await expect(ensureAppOffline('palate')).resolves.toMatchObject({ state: 'saved' });

    expect(mocks.getAppStatus).toHaveBeenCalledWith('palate');
    expect(mocks.downloadApp).not.toHaveBeenCalled();
    expect(get(cachedSlugs).has('palate')).toBe(true);
  });

  test('repairs a saved app when the offline copy was evicted', async () => {
    cachedSlugs.set(new Set(['palate']));
    offlineStatuses.set({ palate: saved('palate') });
    mocks.getAppStatus.mockResolvedValueOnce({
      slug: 'palate',
      state: 'evicted',
      phase: 'evicted',
      done: 0,
      total: 1,
      error: 'Saved copy missing',
    });
    mocks.downloadApp.mockResolvedValueOnce(saved('palate'));

    await expect(ensureAppOffline('palate')).resolves.toMatchObject({ state: 'saved' });

    expect(mocks.getAppStatus).toHaveBeenCalledWith('palate');
    expect(mocks.downloadApp).toHaveBeenCalledWith('palate', expect.any(Function));
    expect(get(cachedSlugs).has('palate')).toBe(true);
  });

  test('does not mark a partial download as cached', async () => {
    mocks.downloadApp.mockResolvedValueOnce({
      slug: 'wayfarer',
      state: 'partial',
      phase: 'partial',
      done: 4,
      total: 5,
      error: 'Saved copy incomplete',
    });

    await expect(ensureAppOffline('wayfarer')).resolves.toMatchObject({ state: 'partial' });

    expect(get(cachedSlugs).has('wayfarer')).toBe(false);
    expect(get(offlineStatuses).wayfarer).toMatchObject({ state: 'partial' });
  });
});
