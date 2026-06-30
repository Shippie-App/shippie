/**
 * appState — the pure, reactive selector for the harmonization contract.
 *
 * It derives a tool's DYNAMIC, per-device state (relationship, offline,
 * update, actions) from raw store inputs. Kept deliberately free of
 * Svelte, IO, and the static AppDisplay model so it can be unit-tested
 * exhaustively and recomputed on any tick without churning display data.
 *
 * See docs/superpowers/specs/2026-06-04-dock-tools-drawer-harmonization-design.md §3.2.
 */

import type { AppDownloadState } from '$lib/offline/download-app';
import type { UpdateSeverity } from '$lib/container/update-status';
import type {
  OfflineState,
  Relationship,
  AppActions,
  AppState,
  UpdateState,
} from './types';

export interface AppStateInput {
  slug: string;
  isRunning: boolean;
  savedSlugs: ReadonlySet<string>;
  recentSlugs: ReadonlySet<string>;
  /** Missing entry (catalog rows often have none) maps to OfflineState 'none'. */
  download: AppDownloadState | null | undefined;
  updateSeverity: UpdateSeverity | null;
  surface: 'dock' | 'apps' | 'drawer';
}

/** Re-bucket the 8-value AppDownloadState into the 5-value OfflineState. */
export function offlineStateFromDownload(
  download: AppDownloadState | null | undefined,
): OfflineState {
  switch (download) {
    case null:
    case undefined:
    case 'idle':
      return 'none';
    case 'requested':
    case 'downloading':
    case 'verifying':
      return 'saving';
    case 'saved':
      return 'ready';
    case 'partial':
    case 'evicted':
      return 'needs-refresh';
    case 'error':
      return 'failed';
  }
}

/** Collapse the 3-value UpdateSeverity into the contract's UpdateState. */
export function updateStateFromSeverity(severity: UpdateSeverity | null): UpdateState {
  switch (severity) {
    case 'review':
      return 'update';
    case 'attention':
      return 'needs-review';
    case 'quiet':
    case null:
      return 'none';
  }
}

function relationshipFor(input: AppStateInput): Relationship {
  if (input.isRunning) return 'running';
  if (input.savedSlugs.has(input.slug)) return 'saved';
  if (input.recentSlugs.has(input.slug)) return 'recent';
  return 'catalog';
}

export function appState(input: AppStateInput): AppState {
  const relationship = relationshipFor(input);
  const offlineState = offlineStateFromDownload(input.download);
  const updateState = updateStateFromSeverity(input.updateSeverity);

  // Actions derive from RAW membership, not the collapsed relationship.
  // A tool can be both running and saved — its dominant `relationship`
  // is 'running' (for the label), but it is still saved, so save must
  // stay hidden and remove must stay available. Deriving from
  // `relationship === 'saved'` would mis-handle that overlap.
  const isSaved = input.savedSlugs.has(input.slug);
  const offlineCopyUnavailable =
    offlineState !== 'ready' && offlineState !== 'saving';
  const savedButUnavailable = isSaved && offlineCopyUnavailable;

  const actions: AppActions = {
    open: true,
    info: true,
    // Hide only when the offline copy is ready or actively saving. A
    // saved-in-Apps slug with no capsule yet must still offer Save offline.
    save: offlineState === 'saving' ? false : !isSaved || savedButUnavailable,
    close: input.isRunning,
	    // Saved apps unsave; recents can be forgotten too (a little × on the Dock).
    // Never on the Tools catalog surface.
    remove: (isSaved || input.recentSlugs.has(input.slug)) && input.surface !== 'apps',
    review: updateState !== 'none',
  };

  return { relationship, offlineState, updateState, actions };
}
