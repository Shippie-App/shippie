import { describe, expect, test } from 'vitest';
import { appState, type AppStateInput } from './app-state';
import type { AppDownloadState } from '$lib/offline/download-app';
import type { UpdateSeverity } from '$lib/container/update-status';
import type { OfflineState, UpdateState } from './types';

function input(overrides: Partial<AppStateInput> = {}): AppStateInput {
  return {
    slug: 'demo',
    isRunning: false,
    savedSlugs: new Set<string>(),
    recentSlugs: new Set<string>(),
    download: 'idle',
    updateSeverity: null,
    surface: 'dock',
    ...overrides,
  };
}

describe('appState — offlineState bucket (every AppDownloadState)', () => {
  const cases: Array<[AppDownloadState | null | undefined, OfflineState]> = [
    [null, 'none'],
    [undefined, 'none'],
    ['idle', 'none'],
    ['requested', 'saving'],
    ['downloading', 'saving'],
    ['verifying', 'saving'],
    ['saved', 'ready'],
    ['partial', 'needs-refresh'],
    ['evicted', 'needs-refresh'],
    ['error', 'failed'],
  ];
  test.each(cases)('download %s -> offlineState %s', (download, expected) => {
    expect(appState(input({ download })).offlineState).toBe(expected);
  });
});

describe('appState — updateState (every UpdateSeverity)', () => {
  const cases: Array<[UpdateSeverity | null, UpdateState]> = [
    [null, 'none'],
    ['quiet', 'none'],
    ['review', 'update'],
    ['attention', 'needs-review'],
  ];
  test.each(cases)('updateSeverity %s -> updateState %s', (updateSeverity, expected) => {
    expect(appState(input({ updateSeverity })).updateState).toBe(expected);
  });
});

describe('appState — relationship priority running > saved > recent > catalog', () => {
  test('running wins over saved and recent', () => {
    expect(
      appState(
        input({
          isRunning: true,
          savedSlugs: new Set(['demo']),
          recentSlugs: new Set(['demo']),
        }),
      ).relationship,
    ).toBe('running');
  });

  test('saved wins over recent', () => {
    expect(
      appState(
        input({ savedSlugs: new Set(['demo']), recentSlugs: new Set(['demo']) }),
      ).relationship,
    ).toBe('saved');
  });

  test('recent when only in recent', () => {
    expect(appState(input({ recentSlugs: new Set(['demo']) })).relationship).toBe('recent');
  });

  test('catalog when in no set and not running', () => {
    expect(appState(input()).relationship).toBe('catalog');
  });
});

describe('appState — actions', () => {
  test('open and info are always true', () => {
    const { actions } = appState(input({ surface: 'apps' }));
    expect(actions.open).toBe(true);
    expect(actions.info).toBe(true);
  });

  test('close is true only when running', () => {
    expect(appState(input({ isRunning: true })).actions.close).toBe(true);
    expect(appState(input({ isRunning: false })).actions.close).toBe(false);
  });

  test('remove is true for a saved tool off the tools surface', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), surface: 'dock' })).actions.remove,
    ).toBe(true);
    expect(
      appState(input({ savedSlugs: new Set(['demo']), surface: 'drawer' })).actions.remove,
    ).toBe(true);
  });

  test('remove is never true on the tools surface', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), surface: 'apps' })).actions.remove,
    ).toBe(false);
  });

  test('review tracks updateState !== none', () => {
    expect(appState(input({ updateSeverity: 'attention' })).actions.review).toBe(true);
    expect(appState(input({ updateSeverity: 'review' })).actions.review).toBe(true);
    expect(appState(input({ updateSeverity: 'quiet' })).actions.review).toBe(false);
    expect(appState(input({ updateSeverity: null })).actions.review).toBe(false);
  });
});

describe('appState — save action (the bug-magnet: saved-but-broken keeps repair visible)', () => {
  test('save is true for an unsaved catalog tool', () => {
    expect(appState(input()).actions.save).toBe(true);
  });

  test('save is true for a recent (not yet saved) tool', () => {
    expect(appState(input({ recentSlugs: new Set(['demo']) })).actions.save).toBe(true);
  });

  test('save HIDES for a saved tool whose offline copy is healthy (ready)', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'saved' })).actions.save,
    ).toBe(false);
  });

  test('save STAYS VISIBLE for a saved tool with no offline copy yet', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'idle' })).actions.save,
    ).toBe(true);
  });

  test('save STAYS VISIBLE (repair) for a saved tool whose offline copy needs-refresh', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'partial' })).actions.save,
    ).toBe(true);
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'evicted' })).actions.save,
    ).toBe(true);
  });

  test('save STAYS VISIBLE (repair) for a saved tool whose offline copy failed', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'error' })).actions.save,
    ).toBe(true);
  });

  test('save HIDES while a saved tool is actively saving (in progress, not broken)', () => {
    expect(
      appState(input({ savedSlugs: new Set(['demo']), download: 'downloading' })).actions.save,
    ).toBe(false);
  });

  test('save HIDES while an unsaved tool is actively saving', () => {
    expect(appState(input({ download: 'downloading' })).actions.save).toBe(false);
  });
});

describe('appState — running+saved overlap (actions decouple from dominant relationship)', () => {
  const runningAndSavedHealthy = () =>
    appState(input({ isRunning: true, savedSlugs: new Set(['demo']), download: 'saved' }));

  test('relationship label is running (dominant) but the tool is still saved', () => {
    expect(runningAndSavedHealthy().relationship).toBe('running');
  });

  test('save STAYS HIDDEN for a running tool that is already saved + healthy', () => {
    expect(runningAndSavedHealthy().actions.save).toBe(false);
  });

  test('remove STAYS AVAILABLE for a running tool that is saved (not derived from relationship)', () => {
    expect(runningAndSavedHealthy().actions.remove).toBe(true);
  });

  test('close is available because it is running', () => {
    expect(runningAndSavedHealthy().actions.close).toBe(true);
  });

  test('running + saved + broken offline copy shows repair (save) AND remove AND close', () => {
    const s = appState(
      input({ isRunning: true, savedSlugs: new Set(['demo']), download: 'error' }),
    );
    expect(s.actions.save).toBe(true);
    expect(s.actions.remove).toBe(true);
    expect(s.actions.close).toBe(true);
  });
});
