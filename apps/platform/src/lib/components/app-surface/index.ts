export { default as AppRow } from './AppRow.svelte';
export { default as AppCard } from './AppCard.svelte';
export { launcherAppToAppDisplay, containerAppToAppDisplay } from './adapters';
export {
  appState,
  offlineStateFromDownload,
  updateStateFromSeverity,
  type AppStateInput,
} from './app-state';
export { relationshipLabel, updateChipLabel, saveActionLabel } from './labels';
export {
  createAppLaunch,
  isPlainActivation,
  resolveHardFallbackTarget,
  prefetchTargets,
  HARD_LAUNCH_FALLBACK_MS,
  type AppLaunchDeps,
  type AppLaunchController,
  type LaunchActivationLike,
} from './use-app-launch';
export {
  DRAWER_PER_SECTION,
  DOCK_RUNNING_CAP,
  DOCK_RECENT_CAP,
  DOCK_SAVED_CAP,
  APPS_PAGE_SIZE,
} from './scale';
export type {
  AppDisplay,
  AppDisplayFields,
  AppTier,
  Relationship,
  OfflineState,
  UpdateState,
  AppActions,
  AppState,
} from './types';
