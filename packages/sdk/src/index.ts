/**
 * @shippie/sdk — client SDK for Shippie apps.
 *
 * Local App model: shippie.local.db, shippie.local.files, local AI, intents,
 * install/meta, and proof events are the first-class maker surface. Legacy
 * configure()/auth/db/files adapter APIs remain for compatibility, but public
 * marketplace deploys are scanned for device-first eligibility and cannot
 * require external auth or third-party user-data storage.
 *
 * Three consumption modes:
 *   1. npm import:
 *        import { shippie } from '@shippie/sdk'
 *        await shippie.local.db.save('receipts', receipt)
 *
 *   2. Same-origin script tag (injected by the platform):
 *        <script src="/__shippie/sdk.js" async></script>
 *        // worker injects install, local runtime, proof, and Your Data support
 *
 *   3. CDN script tag:
 *        <script src="https://cdn.shippie.app/sdk/v2.latest.js" async></script>
 *
 * Device-first public SDK.
 */
import * as authApi from './auth.ts';
import * as dbApi from './db.ts';
import * as filesApi from './files.ts';
import * as feedbackApi from './feedback.ts';
import * as feedsApi from './feeds.ts';
import * as installApi from './install.ts';
import * as nativeApi from './native/index.ts';
import { local as localRuntime } from './local.ts';
import { meta } from './meta.ts';
import { flush, getAnalyticsHealth, track } from './analytics.ts';
import { configure, isConfigured, getBackendMeta } from './configure.ts';
import { backup as backupApi } from './backup.ts';
import { startInstallRuntime } from './wrapper/install-runtime.ts';
import { configureProof } from './wrapper/proof.ts';
import { configureKindEmitter } from './wrapper/kind-emitter.ts';

export const shippie = {
  version: '2.0.0' as const,

  /** Legacy adapter configuration. Not accepted for public local app deploys. */
  configure,

  /** Check whether a backend has been configured. */
  isConfigured,

  /** Read backend metadata injected by the worker (script-tag path). */
  getBackendMeta,

  auth: {
    getUser: authApi.getUser,
    signIn: authApi.signIn,
    signOut: authApi.signOut,
    onChange: authApi.onChange,
    getToken: authApi.getToken,
  },

  db: {
    set: dbApi.set,
    get: dbApi.getItem,
    list: dbApi.list,
    delete: dbApi.remove,
  },

  files: {
    upload: filesApi.upload,
    get: filesApi.getFile,
    delete: filesApi.remove,
  },

  feedback: {
    open: feedbackApi.open,
    submit: feedbackApi.submit,
  },

  /**
   * shippie.feeds — lane-3 data refresh (live scores, fixtures, prices). Silent, cached,
   * offline-friendly. Reads a versioned snapshot envelope from the platform and keeps the
   * last-good copy on device. See the Feed Protocol spec.
   */
  feeds: {
    get: feedsApi.get,
    cached: feedsApi.cached,
    subscribe: feedsApi.subscribe,
    configure: feedsApi.configureFeeds,
  },

  install: {
    status: installApi.status,
    prompt: installApi.prompt,
    instructions: installApi.instructions,
  },

  native: {
    share: nativeApi.share,
    haptics: nativeApi.haptics,
    deviceInfo: nativeApi.deviceInfo,
    clipboard: nativeApi.clipboard,
    appState: nativeApi.appState,
    notifications: nativeApi.notifications,
    appReview: nativeApi.appReview,
    deepLink: nativeApi.deepLink,
    isInCapacitor: nativeApi.isInCapacitor,
  },

  local: localRuntime,

  /**
   * shippie.backup — encrypted, opt-in cloud backup. Drive is the
   * only provider in v1. See `@shippie/backup-providers` for details
   * on the encryption envelope (Argon2id-derived key + AES-256-GCM).
   */
  backup: backupApi,

  track,
  flush,
  analytics: {
    health: getAnalyticsHealth,
  },
  meta,

  /**
   * Boot the PWA install funnel (IAB bounce, smart-prompt banner,
   * dwell tracking). The IIFE bundle at `/__shippie/sdk.js` calls this
   * automatically on maker subdomains. npm consumers (e.g. the Shippie
   * marketplace) call it explicitly with a custom `trackEndpoint`.
   */
  startInstallRuntime,
};

export default shippie;

// Side effect: expose on window when the bundle loads in a browser, and
// auto-boot the install runtime so every maker app that loads
// `/__shippie/sdk.js` gets the funnel without writing any code.
// The auto-boot is idempotent (second call's cleanup supersedes first)
// and no-ops if the user is already in standalone mode.
if (typeof window !== 'undefined') {
  (window as unknown as { shippie?: typeof shippie }).shippie = shippie;
  // Defer one tick so the maker's <head>/<body> has time to render
  // before we query the DOM.
  queueMicrotask(() => {
    try {
      startInstallRuntime();
      void bootstrapWrapperProofRuntime();
    } catch {
      // Never let a wrapper error break the maker's app.
    }
  });
}

interface WrapperMeta {
  slug?: string;
  appSlug?: string;
  workflow_probes?: string[];
  allowed_connect_domains?: string[];
}

let wrapperProofBooted = false;

async function bootstrapWrapperProofRuntime(): Promise<void> {
  if (wrapperProofBooted || typeof window === 'undefined') return;
  wrapperProofBooted = true;

  try {
    const meta = await resolveWrapperMeta();
    const appSlug = meta?.slug ?? meta?.appSlug;
    if (!appSlug) return;

    configureProof({ appSlug });
    configureKindEmitter({
      workflowProbes: meta?.workflow_probes ?? [],
      allowedHosts: meta?.allowed_connect_domains ?? [],
    });
  } catch {
    // Runtime proof is best-effort. The installed app must keep running
    // even if metadata is unavailable or a browser blocks the probe.
  }
}

async function resolveWrapperMeta(): Promise<WrapperMeta | null> {
  const injected = (window as unknown as { __shippie_meta?: WrapperMeta }).__shippie_meta;
  if (injected?.slug || injected?.appSlug) return injected;

  try {
    const response = await fetch('/__shippie/meta', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return injected ?? null;
    return (await response.json()) as WrapperMeta;
  } catch {
    return injected ?? null;
  }
}

export type { ConfigureOptions } from './configure.ts';
export type { FeedEnvelope, FeedSourceKind } from './feeds.ts';
export type { BackendAdapter, BackendUser } from './backends/types.ts';
export type { LoadLocalRuntimeOptions, ShippieLocalRuntimeGlobal } from './local.ts';
export type * from './types.ts';

export { ShippieSDKError, isShippieSDKError } from './errors.ts';
export type { ShippieSDKErrorCode } from './errors.ts';

export { shippieFooter } from './footer.ts';
export type { ShippieFooterOptions } from './footer.ts';

export { useKeyboard } from './wrapper/use-keyboard.ts';
export type { UseKeyboardOptions } from './wrapper/use-keyboard.ts';

export { matchesStandalone } from './wrapper/standalone.ts';
export { useSafeArea } from './wrapper/safe-area.ts';
export type { SafeAreaInsets } from './wrapper/safe-area.ts';
export { useViewport } from './wrapper/viewport.ts';
export type { ViewportSnapshot } from './wrapper/viewport.ts';
export {
  SHIPPIE_DATA_STANDARD_VERSION,
  createShippieDataPolicy,
  defaultShippieDataPolicy,
  type ShippieDataMigration,
  type ShippieDataMode,
  type ShippieDataPolicy,
  type ShippieDataRecovery,
  type ShippieDataRealtime,
  type ShippieDataSnapshots,
  type ShippieDataMedia,
} from './data-standard.ts';
