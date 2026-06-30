/**
 * Container shell — types, constants, pure helpers, and crypto helpers.
 *
 * Phase A1 of the post-codex plan splits `+page.svelte` (1389 lines) into
 * focused modules. This module owns everything that has no reactive state
 * or DOM dependency: data shapes, defaults, persistence schema, key
 * derivation, encrypted backup encode/decode.
 *
 * The Svelte component still owns reactive runes (`$state`, `$derived`,
 * `$effect`), DOM event listeners, and orchestration. Anything pure
 * lives here and can be unit-tested without a DOM.
 */

import type { AppLayout } from './app-stage';
import { firstPartyPresentationFor } from '$lib/_generated/first-party-presentation';
import {
  SHIPPIE_BACKUP_SCHEMA,
  SHIPPIE_PERMISSIONS_SCHEMA,
  assessDataPassportCompatibility,
  createAppReceipt,
  type AppKind,
  type AppDataPassportRecord,
  type AppPackageManifest,
  type AppPermissions,
  type AppReceipt,
  type TrustReport,
} from '@shippie/app-package-contract';
import { ARCADE_GAME_SLUGS } from '$lib/showcase-slugs';

const INTERNAL_ARCADE_GAME_SLUGS: ReadonlySet<string> = new Set(ARCADE_GAME_SLUGS);

export type ContainerSection = 'home' | 'create' | 'data' | 'access';
export type ContainerVisibility = 'public' | 'unlisted' | 'private' | 'team' | 'local';

export type AppSpaceContext = {
  spaceId: string;
  role: string | null;
  joinToken: string | null;
  source: 'url' | 'private-join';
};

export type ContainerApp = {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  description: string;
  appKind: AppKind;
  entry: string;
  labelKind: 'Local' | 'Connected' | 'Cloud';
  icon: string;
  accent: string;
  iconUrl?: string | null;
  themeColor?: string | null;
  version: string;
  packageHash: string;
  data?: AppDataPassportRecord;
  standaloneUrl: string;
  visibility?: ContainerVisibility;
  owned?: boolean;
  permissions: AppPermissions;
  trust?: Pick<TrustReport, 'containerEligibility' | 'privacy' | 'security'>;
  /** AppProfile category, used by C1 agent strategies. Optional. */
  category?: string;
  /** Maker viewport contract (Phase E). Default behaviour is 'responsive'. */
  layout?: AppLayout;
  /** Aspect ratio (e.g. '16/9') for layout: 'fixedAspect'. */
  aspectRatio?: string;
  /**
   * Slate-curation surface. Comes from the per-showcase shippie.json
   * `curation.surface` block via the generated first-party manifest.
   * `featured` shows in the main marketplace; `arcade` shows in
   * /arcade; `labs` shows in /labs; `archived` is hidden everywhere
   * but still served at the direct URL (and via SLUG_ALIASES if a
   * successor is set). Defaults to `featured` when the manifest has
   * no entry for the slug (third-party apps, etc.).
   */
  surface?: import('$lib/_generated/first-party-curation').CurationSurface;
  /**
   * Product role for first-party curation. This is deliberately separate
   * from `surface` (where it appears) and `visibility` (who may see it).
   */
  tier?: import('$lib/_generated/first-party-curation').CurationTier;
  /**
   * Dev-only URL for the showcase's Vite dev server. When set, the
   * container loads this URL in the iframe instead of synthesising a
   * fixture page via `appSrcdoc`. Leave undefined in production.
   */
  devUrl?: string;
  spaces?: AppPackageManifest['spaces'];
};

export type BridgeLog = {
  id: string;
  appId: string;
  at: string;
  capability: string;
  method: string;
  summary: string;
};

export type LocalRow = {
  id: string;
  table: string;
  payload: unknown;
  createdAt: string;
};

export type UpdateCard = {
  app: ContainerApp;
  receipt: AppReceipt;
  versionChanged: boolean;
  packageHashChanged: boolean;
  permissionsChanged: boolean;
  kindChanged: boolean;
  addedPermissions: string[];
  removedPermissions: string[];
  addedNetworkDomains: string[];
  removedNetworkDomains: string[];
  dataCompatibility: import('@shippie/app-package-contract').DataPassportCompatibility;
  latestSecurityScore: number | null;
  latestPrivacyGrade: string | null;
  containerEligibility: string | null;
};

export type PackageFileCache = {
  mimeType: string;
  text?: string;
  dataUrl: string;
};

export type ContainerState = {
  openAppIds: string[];
  importedApps?: ContainerApp[];
  packageFilesByApp?: Record<string, Record<string, PackageFileCache>>;
  receiptsByApp: Record<string, AppReceipt>;
  rowsByApp: Record<string, LocalRow[]>;
  /** Phase A2 — cross-app intent grants. Per-pair `consumer → provider`. */
  intentGrants?: Record<string, Record<string, boolean>>;
  /** Phase P1A.3 — transferDrop grants. Per-pair `source → target`. */
  transferGrants?: Record<string, Record<string, boolean>>;
  /** Phase C1 — dismissed insight ids → ms timestamp of dismissal. */
  dismissedInsightIds?: Record<string, number>;
};

export const STORAGE_KEY = 'shippie.container.v1';

/**
 * Map a declared `permissions` string array (from an app's `shippie.json`
 * `"permissions"` field) to the browser device-access `media` capability the
 * iframe `allow=` attribute is derived from (see `frame-allow.ts`).
 *
 * Accepted token aliases (case-insensitive):
 *   - `camera`                  → camera
 *   - `microphone` | `mic`      → microphone
 *   - `geolocation` | `location`→ geolocation
 *
 * Unknown tokens (e.g. spaces-role tokens like `read`/`write`, or the
 * object-form maker permissions) are ignored. Returns `undefined` when no
 * media token is present so apps that need nothing stay at the safe baseline.
 */
export function mediaFromPermissionTokens(
  permissions?: readonly string[],
): import('@shippie/app-package-contract').MediaPermissions | undefined {
  if (!permissions || permissions.length === 0) return undefined;
  const media: { camera?: true; microphone?: true; geolocation?: true } = {};
  for (const raw of permissions) {
    if (typeof raw !== 'string') continue;
    const token = raw.trim().toLowerCase();
    if (token === 'camera') media.camera = true;
    else if (token === 'microphone' || token === 'mic') media.microphone = true;
    else if (token === 'geolocation' || token === 'location') media.geolocation = true;
  }
  return Object.keys(media).length > 0 ? media : undefined;
}

export const localPermissions = (
  namespace: string,
  intents?: {
    provides?: string[];
    consumes?: string[];
    /** P1A.3 — declared transfer-drop kinds this app can accept. */
    acceptsTransfer?: string[];
  },
  /**
   * Declared `shippie.json#permissions` string array. Mapped to
   * `capabilities.media` (camera/microphone/geolocation) so the iframe
   * `allow=` attribute grants the device-access tokens the app needs.
   */
  permissions?: readonly string[],
): AppPermissions => {
  const media = mediaFromPermissionTokens(permissions);
  return {
    schema: SHIPPIE_PERMISSIONS_SCHEMA,
    capabilities: {
      localDb: { enabled: true, namespace },
      localFiles: { enabled: true, namespace },
      feedback: { enabled: true },
      analytics: { enabled: true, mode: 'aggregate-only' },
      ...(intents && (intents.provides || intents.consumes)
        ? {
            crossAppIntents: {
              provides: intents.provides ?? [],
              consumes: intents.consumes ?? [],
            },
          }
        : {}),
      ...(intents?.acceptsTransfer && intents.acceptsTransfer.length > 0
        ? { acceptsTransfer: { kinds: intents.acceptsTransfer } }
        : {}),
      ...(media ? { media } : {}),
    },
  };
};

type CuratedAppSpec = {
  slug: string;
  name: string;
  shortName: string;
  description: string;
  appKind: ContainerApp['appKind'];
  icon?: string;
  accent: string;
  category?: string;
  visibility?: ContainerVisibility;
  surface?: ContainerApp['surface'];
  tier?: ContainerApp['tier'];
  layout?: AppLayout;
  aspectRatio?: string;
  port: number;
  intents?: Parameters<typeof localPermissions>[1];
  /**
   * Declared `shippie.json#permissions` tokens for this app. Threaded into
   * `localPermissions` → `capabilities.media` so apps that use
   * camera/microphone/geolocation keep the matching iframe `allow=` token.
   * Source of truth is the app's own `shippie.json#permissions` array; keep
   * the two in sync. Empty/absent ⇒ safe baseline (no device access).
   */
  permissions?: readonly string[];
};

function labelKindForAppKind(kind: AppKind): ContainerApp['labelKind'] {
  if (kind === 'local') return 'Local';
  if (kind === 'cloud') return 'Cloud';
  return 'Connected';
}

function defaultAppDataPassport(slug: string): AppDataPassportRecord {
  const family = slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'local-tool';
  return {
    schemaVersion: 1,
    family,
    schema: `${family}.v1`,
  };
}

/**
 * Stable fallback identity for curated tools when the DB package registry is
 * unavailable. This must never depend on array order: adding one new tool
 * should not make every saved tool look like it has an update.
 */
export function curatedPackageHash(slug: string, version = '1'): string {
  const seed = `${slug || 'tool'}@${version || '1'}`;
  const chunks: string[] = [];
  for (let i = 0; i < 8; i += 1) chunks.push(fnv1aHex(`${seed}:${i}`));
  return `sha256:${chunks.join('')}`;
}

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function curatedApp(spec: CuratedAppSpec): ContainerApp {
  const version = '1';
  const presentation = firstPartyPresentationFor(spec.slug);
  return {
    id: `app_${spec.slug.replace(/-/g, '_')}`,
    slug: spec.slug,
    name: spec.name,
    shortName: spec.shortName,
    description: spec.description,
    appKind: spec.appKind,
    entry: 'app/index.html',
    labelKind: labelKindForAppKind(spec.appKind),
    icon: spec.icon ?? initials(spec.name),
    accent: spec.accent,
    iconUrl: presentation?.icon ?? null,
    themeColor: spec.accent,
    version,
    packageHash: curatedPackageHash(spec.slug, version),
    data: defaultAppDataPassport(spec.slug),
    standaloneUrl: `/run/${spec.slug}`,
    visibility: spec.visibility ?? 'public',
    permissions: localPermissions(spec.slug, spec.intents, spec.permissions),
    category: spec.category,
    surface: spec.surface,
    tier: spec.tier,
    layout: spec.layout,
    aspectRatio: spec.aspectRatio,
    devUrl: `http://localhost:${spec.port}/`,
  };
}

const curatedAppSpecs: CuratedAppSpec[] = [
  {
    slug: 'palate',
    name: 'Palate',
    shortName: 'palate.',
    description:
      'A local-first recipe remix studio. Capture, scale, and riff on any recipe — dietary constraints, AI chef, meal planner, cook mode. Offline, all local.',
    appKind: 'local',
    icon: 'PA',
    accent: '#b85c26',
    category: 'cooking',
    port: 5268,
    intents: {
      provides: ['recipe-saved', 'recipe-remixed', 'meal-planned', 'shopping-list', 'cooked-meal'],
      consumes: ['pantry-inventory'],
    },
  },
  {
    slug: 'fermentation',
    name: 'Fermentation',
    shortName: 'Ferment',
    description:
      'A live fermentation cockpit for bread, beer, pickles, kombucha, yoghurt, and long-running kitchen experiments. Track batches, temperature shifts, intervention windows, and notes — offline, all local.',
    appKind: 'local',
    icon: 'FE',
    accent: '#c76b2a',
    category: 'cooking',
    port: 5271,
    intents: {
      provides: ['fermentation-started', 'fermentation-note', 'dough-ferment-started', 'dough-ready'],
      consumes: ['shopping-list'],
    },
  },
  {
    slug: 'glow',
    name: 'Glow',
    shortName: 'Glow',
    description:
      'A calm, private skincare companion — understand your skin, keep a real shelf, build AM/PM routines, check ingredient conflicts, track progress, and export a derm prep report. Local-first, no account.',
    appKind: 'local',
    icon: 'GL',
    accent: '#c4849a',
    category: 'health-fitness',
    port: 5272,
    permissions: ['camera'],
    intents: {
      provides: [
        'skin-profile-created',
        'skincare-product-added',
        'skincare-routine-updated',
        'skin-checkin-logged',
        'derm-report-exported',
      ],
      consumes: ['hydration-logged', 'sleep-logged', 'cycle-logged'],
    },
  },
  {
    slug: 'chiwit',
    name: 'Chiwit',
    shortName: 'Chiwit',
    description: 'A calm daily check-in for mind, body, and spirit. Mood in words, the little things, gentle patterns — local, private, yours.',
    appKind: 'local',
    icon: 'CH',
    accent: '#A84136',
    category: 'health',
    port: 5251,
    intents: {
      provides: ['mood-logged', 'sleep-logged', 'hydration-logged', 'workout-completed', 'mindful-session', 'symptom-logged', 'body-metrics-logged'],
      consumes: ['cooked-meal', 'caffeine-logged', 'coffee-brewed', 'brewed-tea', 'wellness-ritual'],
    },
  },
  {
    slug: 'sleep',
    name: 'Sleep',
    shortName: 'Sleep',
    description: 'Private sleep log and seven-night trend that feeds Chiwit.',
    appKind: 'local',
    icon: 'SL',
    accent: '#6F73D2',
    category: 'health',
    port: 5253,
    intents: {
      provides: ['sleep-logged'],
    },
  },
  {
    slug: 'journal',
    name: 'Journal',
    shortName: 'Journal',
    description: 'A private local journal with on-device sentiment and local-only entries.',
    appKind: 'local',
    icon: 'J',
    accent: '#3F6EE0',
    category: 'journal',
    port: 5181,
    intents: {
      consumes: ['shopping-list', 'cooked-meal', 'workout-completed', 'body-metrics-logged'],
    },
  },
  {
    slug: 'parade-companion',
    name: 'Parade Companion — Islington',
    shortName: 'Parade',
    description: 'Offline map, group meet-up plan, safety info, and honest bus sightings for the Islington victory parade.',
    appKind: 'local',
    icon: 'PC',
    accent: '#C8102E',
    category: 'tools',
    port: 5252,
    permissions: ['geolocation'],
  },
  {
    slug: 'corporate-demo',
    name: 'Apex Leadership Conference 2026',
    shortName: 'Apex',
    description: 'Conference guide. No login. Works offline.',
    appKind: 'local',
    icon: 'AL',
    accent: '#E8603C',
    category: 'tools',
    visibility: 'private',
    surface: 'archived',
    tier: 'private-flagship',
    port: 5262,
    intents: {
      provides: ['event.session.attendance', 'event.feedback'],
    },
  },
  {
    slug: 'race-demo',
    name: 'Hackney Half Marathon 2026',
    shortName: 'Race Demo',
    description: 'Race guide. GPS works offline. No signal needed.',
    appKind: 'local',
    icon: '13',
    accent: '#00D4AA',
    category: 'health-fitness',
    visibility: 'private',
    surface: 'archived',
    tier: 'private-flagship',
    port: 5258,
    intents: {
      provides: ['race.finished', 'race.cutoff-risk', 'race.gps-fix'],
    },
    permissions: ['geolocation'],
  },
  {
    slug: 'whiteboard',
    name: 'Whiteboard',
    shortName: 'Board',
    description: 'A shared sketch space for nearby groups and venue sessions.',
    appKind: 'connected',
    icon: 'WB',
    accent: '#4E7C9A',
    category: 'creativity',
    port: 5182,
  },
  {
    slug: 'live-room',
    name: 'Live Room',
    shortName: 'Live',
    description: 'Same-room quiz and buzzer sessions over the local mesh.',
    appKind: 'connected',
    icon: 'LR',
    accent: '#E8603C',
    category: 'social',
    port: 5183,
  },
  {
    slug: 'habit-tracker',
    name: 'Habit Tracker',
    shortName: 'Habits',
    description: 'Daily habits that auto-check when other Shippie apps emit matching events.',
    appKind: 'local',
    icon: 'HT',
    accent: '#5EA777',
    category: 'fitness',
    port: 5184,
    intents: { consumes: ['cooked-meal', 'workout-completed', 'mindful-session'] },
  },
  {
    slug: 'pantry-scanner',
    name: 'Pantry Scanner',
    shortName: 'Pantry',
    description: 'Scan barcodes and identify pantry items with on-device vision.',
    appKind: 'local',
    icon: 'PS',
    accent: '#74A57F',
    category: 'cooking',
    port: 5186,
    intents: { provides: ['pantry-inventory', 'pantry-low'] },
    permissions: ['camera'],
  },
  {
    slug: 'meal-planner',
    name: 'Meal Planner',
    shortName: 'Meals',
    description: 'Plan a week of meals from your saved recipes and pantry contents.',
    appKind: 'local',
    icon: 'MP',
    accent: '#E8603C',
    category: 'cooking',
    port: 5187,
    intents: {
      provides: ['shopping-list'],
      consumes: ['shopping-list', 'pantry-inventory', 'budget-limit', 'cooked-meal'],
      acceptsTransfer: ['recipe'],
    },
  },
  {
    slug: 'shopping-list',
    name: 'Shopping List',
    shortName: 'Shopping',
    description: 'A live shopping list that pulls from meal plans and pantry lows.',
    appKind: 'local',
    icon: 'SH',
    accent: '#4E7C9A',
    category: 'tools',
    port: 5188,
    intents: {
      provides: ['needs-restocking'],
      consumes: ['shopping-list', 'pantry-low'],
    },
    // getUserMedia({audio}) for voice items → microphone. `camera` granted
    // defensively for the photo `<input capture="environment">` path even
    // though file-capture inputs don't strictly require the Permissions-Policy
    // token; non-regressive and matches the app's photo+voice promise.
    permissions: ['microphone', 'camera'],
  },
  {
    slug: 'body-metrics',
    name: 'Body Metrics',
    shortName: 'Body',
    description: 'Track weight and body photos. Photos never leave the device.',
    appKind: 'local',
    icon: 'BM',
    accent: '#74A57F',
    category: 'fitness',
    port: 5190,
    intents: { provides: ['body-metrics-logged'] },
  },
  {
    slug: 'mevrouw',
    name: 'Mevrouw',
    shortName: 'Mevrouw',
    description: 'A private space for two phones. No server holds anything between you.',
    appKind: 'connected',
    icon: 'MV',
    accent: '#1F2A24',
    category: 'social',
    port: 5191,
    permissions: ['microphone'],
  },
  {
    slug: 'breath',
    name: 'Breath',
    shortName: 'Breath',
    description: 'Quiet breathing patterns with a visual rhythm and no account.',
    appKind: 'local',
    icon: 'BR',
    accent: '#5E7B5C',
    category: 'wellness',
    port: 5192,
    intents: { provides: ['mindful-session'] },
  },
  {
    slug: 'read-later',
    name: 'Read Later',
    shortName: 'Read',
    description: 'Save articles through the guarded proxy, extract them, and read offline.',
    appKind: 'connected',
    icon: 'RE',
    accent: '#3F51B5',
    category: 'productivity',
    port: 5195,
    intents: { consumes: ['mood-logged'] },
  },
  {
    slug: 'restaurant-memory',
    name: 'Restaurant Memory',
    shortName: 'Eats',
    description: 'Photos and notes per restaurant, on-device only.',
    appKind: 'local',
    icon: 'RM',
    accent: '#A86060',
    category: 'memory',
    port: 5197,
    intents: {
      provides: ['dined-out'],
      consumes: ['cooked-meal'],
    },
    // geolocation for "near me" lookup; camera mirrors the app's own
    // shippie.json declaration (photo capture via <input capture>).
    permissions: ['geolocation', 'camera'],
  },
  {
    slug: 'market-demo',
    name: 'Highbury Market Guide',
    shortName: 'Highbury',
    description: 'A weekly community market guide for stalls, events, visitor info, and digital loyalty stamps.',
    appKind: 'local',
    icon: 'HM',
    accent: '#E8603C',
    category: 'food-drink',
    visibility: 'private',
    surface: 'archived',
    tier: 'private-flagship',
    port: 5265,
    intents: {
      provides: ['market.checked-in', 'market.vendor-viewed', 'market.event-reserved'],
    },
    permissions: ['geolocation'],
  },
  {
    slug: 'restaurant-demo',
    name: 'Locanda Soho - Menu',
    shortName: 'Locanda',
    description: 'Digital restaurant menu and local ordering demo for tables, kitchen, and owner view.',
    appKind: 'local',
    icon: 'LS',
    accent: '#8B1A1A',
    category: 'food-drink',
    visibility: 'private',
    surface: 'archived',
    tier: 'private-flagship',
    port: 5257,
    intents: {
      provides: ['restaurant-order', 'restaurant-feedback'],
    },
  },
  {
    slug: 'show-and-tell',
    name: 'Show and Tell',
    shortName: 'Show',
    description: 'Mesh-only ephemeral scratchpad. Auto-clears when the room empties.',
    appKind: 'connected',
    icon: 'ST',
    accent: '#E0B345',
    category: 'social',
    port: 5198,
  },
  {
    slug: 'match-room',
    name: 'Shippie Match Room',
    shortName: 'Match',
    description: 'Private match rooms for score predictions, quick votes, reactions, and matchday banter.',
    appKind: 'connected',
    icon: 'MR',
    accent: '#0E5C3A',
    category: 'social',
    port: 5249,
    intents: {
      provides: ['matchday-prediction-stats'],
      consumes: ['fantasy-team.saved'],
    },
  },
  {
    slug: 'arcade',
    name: 'Arcade',
    shortName: 'Arcade',
    description: 'One Shippie cabinet for the small games: daily puzzles, reflex runs, room games, and strategy.',
    appKind: 'local',
    icon: 'AR',
    accent: '#F2B94B',
    category: 'games',
    port: 5269,
    intents: {
      provides: ['game.completed', 'puzzle.cleared', 'wave.cleared', 'preference.choice', 'fantasy-team.saved'],
      // World Cup Fantasy lives inside the cabinet and reads match-room's
      // prediction stats — the cabinet absorbs its consume like its provides.
      consumes: ['matchday-prediction-stats'],
    },
  },
  {
    slug: 'world-cup-fantasy',
    name: 'World Cup Fantasy',
    shortName: 'Fantasy',
    description: 'Private 15-player World Cup squad builder with captaincy, chips, and local-only storage.',
    appKind: 'local',
    icon: 'WF',
    accent: '#0E5C3A',
    category: 'games',
    port: 5250,
    intents: {
      provides: ['fantasy-team.saved'],
      consumes: ['matchday-prediction-stats'],
    },
  },
  {
    slug: 'golazo',
    name: 'Golazo',
    shortName: 'Golazo',
    description: 'Call the 2026 World Cup, build your bracket, and share it by link.',
    appKind: 'local',
    icon: 'GZ',
    accent: '#16F08B',
    category: 'games',
    port: 5254,
    intents: {
      provides: ['world-cup-bracket', 'share-card'],
    },
  },
  {
    slug: 'cannon',
    name: 'The Cannon',
    shortName: 'Cannon',
    description:
      'The Arsenal matchday companion — live match state, the season fixture list, the anonymous Terrace fan feed, the post-match Gauge, and the full squad with availability.',
    appKind: 'local',
    icon: 'CN',
    accent: '#EF0107',
    category: 'social',
    port: 5267,
    intents: {
      provides: ['match-starting', 'score-updated', 'fan-reaction'],
    },
  },
  {
    slug: 'quiet',
    name: 'Quiet',
    shortName: 'Quiet',
    description: 'Breath, focus, and mood in one local ritual surface.',
    appKind: 'local',
    icon: 'QU',
    accent: '#5E7B5C',
    category: 'wellness',
    port: 5205,
    intents: {
      provides: ['mindful-session', 'focus-session', 'mood-logged'],
      consumes: ['caffeine-logged', 'workout-completed', 'sleep-logged'],
    },
  },
  {
    slug: 'companion',
    name: 'Companion',
    shortName: 'Companion',
    description: 'Private solo trip preparation, during-mode grounding, and integration. Offline during the session.',
    appKind: 'local',
    icon: 'CM',
    accent: '#C9824B',
    category: 'health-fitness',
    visibility: 'private',
    surface: 'labs',
    tier: 'labs',
    port: 5266,
  },
  {
    slug: 'move',
    name: 'Move',
    shortName: 'Move',
    description: 'Pace, workout, and sleep correlations in one local log.',
    appKind: 'local',
    icon: 'MV',
    accent: '#5EA777',
    category: 'fitness',
    port: 5206,
    intents: {
      provides: ['run-planned', 'workout-completed', 'sleep-logged'],
      consumes: ['caffeine-logged'],
    },
  },
  {
    slug: 'coffee',
    name: 'Coffee',
    shortName: 'Coffee',
    description: 'Ratio dial, bean library, brew timer, and caffeine history.',
    appKind: 'local',
    icon: 'CO',
    accent: '#8B5A3C',
    category: 'cooking',
    port: 5200,
    intents: { provides: ['coffee-brewed', 'caffeine-logged'] },
    permissions: ['camera'],
  },
  {
    slug: 'sip-log',
    name: 'Sip Log',
    shortName: 'Sips',
    description: 'One-tap water, coffee, and tea logging with hydration and caffeine intents.',
    appKind: 'local',
    icon: 'SI',
    accent: '#5EA777',
    category: 'wellness',
    port: 5199,
    intents: { provides: ['hydration-logged', 'caffeine-logged'] },
  },
  {
    slug: 'steep',
    name: 'Steep',
    shortName: 'Steep',
    description: 'A device-first notebook for medicinal tea blends. Loose-leaf, brewed properly.',
    appKind: 'local',
    icon: 'SP',
    accent: '#2F4A3A',
    category: 'wellness',
    port: 5225,
    intents: { provides: ['brewed-tea', 'wellness-ritual'] },
  },
  {
    slug: 'hearth',
    name: 'Hearth',
    shortName: 'Hearth',
    description: 'Household chores, fridge notes, and dinner plans over the local mesh.',
    appKind: 'connected',
    icon: 'HE',
    accent: '#5EA777',
    category: 'home',
    port: 5207,
    intents: {
      provides: ['household-note', 'chore-done', 'dinner-planned'],
      consumes: ['needs-restocking', 'cooked-meal'],
    },
  },
  {
    slug: 'co-pilot',
    name: 'Co-Pilot',
    shortName: 'CoPilot',
    description: 'Separated co-parent schedules, meds, and handover notes.',
    appKind: 'connected',
    icon: 'CP',
    accent: '#4E7C9A',
    category: 'family',
    port: 5208,
    intents: {
      provides: ['coparent-handover-noted', 'coparent-med-given', 'coparent-day-changed'],
    },
  },
  {
    slug: 'story-studio',
    name: 'Story Studio',
    shortName: 'Stories',
    description: 'Kids draw, dictate, and mesh-share stories with family.',
    appKind: 'connected',
    icon: 'SS',
    accent: '#E0B345',
    category: 'creativity',
    port: 5209,
    intents: {
      provides: ['story-shared', 'story-draft'],
    },
    permissions: ['microphone'],
  },
  {
    slug: 'therapy-notes',
    name: 'Therapy Notes',
    shortName: 'Therapy',
    description: 'Local CBT worksheets, check-ins, and therapist handoff exports.',
    appKind: 'local',
    icon: 'TN',
    accent: '#5E7B5C',
    category: 'wellness',
    port: 5210,
    intents: {
      provides: ['therapy-checkin', 'mood-logged'],
      consumes: ['sleep-logged', 'mindful-session'],
    },
  },
  {
    slug: 'cycle',
    name: 'Cycle',
    shortName: 'Cycle',
    description: 'A private, local-only logbook for your cycle and body — honest predictions, no account, no servers.',
    appKind: 'local',
    icon: 'CY',
    accent: '#c0584c',
    category: 'health',
    port: 5211,
    intents: {
      provides: ['cycle-logged', 'period-started', 'cycle-window-predicted', 'symptom-pattern-detected'],
      consumes: ['mood-logged', 'sleep-logged', 'hydration-logged', 'caffeine-logged', 'body-metrics-logged', 'workout-completed'],
    },
  },
  {
    slug: 'symptom-diary',
    name: 'Symptom Diary',
    shortName: 'Symptoms',
    description: 'Chronic illness symptoms, triggers, medications, and exportable history.',
    appKind: 'local',
    icon: 'SD',
    accent: '#74A57F',
    category: 'health',
    port: 5212,
    intents: {
      provides: ['symptom-logged'],
      consumes: ['sleep-logged', 'mood-logged', 'cooked-meal', 'body-metrics-logged'],
    },
  },
  {
    slug: 'atlas',
    name: 'Atlas',
    shortName: 'Atlas',
    description: 'Offline trip companion for maps, places, photos, and notes.',
    appKind: 'connected',
    icon: 'AT',
    accent: '#4E7C9A',
    category: 'travel',
    port: 5213,
    intents: {
      provides: ['trip-note', 'place-pinned'],
      consumes: ['dined-out'],
    },
    permissions: ['geolocation'],
  },
  {
    slug: 'ledger',
    name: 'Ledger',
    shortName: 'Ledger',
    description: 'Private expense tracking without bank scraping or aggregators.',
    appKind: 'local',
    icon: 'LE',
    accent: '#17694D',
    category: 'money',
    port: 5214,
    intents: {
      provides: ['expense-logged', 'budget-limit'],
      consumes: ['dined-out', 'shopping-list'],
    },
  },
  {
    slug: 'voice-memo',
    name: 'Voice Memo',
    shortName: 'Memo',
    description:
      'Hold to record. Whisper transcribes on this phone. Searchable forever; uploaded never.',
    appKind: 'local',
    icon: 'VM',
    accent: '#A86060',
    category: 'productivity',
    port: 5219,
    intents: { provides: ['memo-recorded'] },
    permissions: ['microphone'],
  },
  {
    slug: 'crewtrip',
    name: 'Crewtrip',
    shortName: 'Crewtrip',
    description: 'Friends-trip command center for itinerary, host broadcasts, polls, games, points, and memories.',
    appKind: 'connected',
    icon: 'CT',
    accent: '#E8603C',
    category: 'travel',
    port: 5215,
    intents: {
      consumes: ['trip-note', 'place-pinned', 'dined-out'],
    },
    // DEFENSIVE: no getUserMedia in-bundle (only <video> playback + file
    // `<input capture>` for trip memories), so strictly nothing is required.
    // Granted microphone+camera defensively because the memories feature
    // captures audio/video and a future code path could call getUserMedia;
    // non-regressive. Revisit if tightening device access further.
    permissions: ['microphone', 'camera'],
  },
  {
    slug: 'receipt-snap',
    name: 'Receipt Snap',
    shortName: 'Receipt',
    description: 'Snap a receipt — extract vendor, total, items on this phone. Photos never leave the device.',
    appKind: 'local',
    icon: 'RC',
    accent: '#5EA777',
    category: 'money',
    port: 5216,
    intents: {
      provides: ['expense-logged', 'dined-out'],
    },
  },
  {
    slug: 'tab',
    name: 'Tab',
    shortName: 'Tab',
    description: 'Split a bill across nearby phones. No accounts. The room code lives only on these phones.',
    appKind: 'connected',
    icon: 'TB',
    accent: '#E8C547',
    category: 'money',
    layout: 'mobilePreferred',
    port: 5218,
    intents: {
      provides: ['tab-item-added', 'tab-settled'],
    },
  },
  {
    slug: 'pitch-forge',
    name: 'Pitch Forge',
    shortName: 'Pitch',
    description:
      'Pitches stay on this phone. Grant proposals, RFP responses, sponsorship asks — drafted by AI in your browser, never uploaded.',
    appKind: 'local',
    icon: 'PF',
    accent: '#17694D',
    category: 'productivity',
    port: 5222,
    intents: {
      provides: ['pitch-drafted', 'pitch-sent'],
    },
  },
  {
    slug: 'touch',
    name: 'Touch',
    shortName: 'Touch',
    description:
      'A follow-up tracker for the 30 people who matter. No sales CRM gravity. Your Rolodex stays yours.',
    appKind: 'local',
    icon: 'TC',
    accent: '#A86060',
    category: 'productivity',
    port: 5221,
    intents: {
      provides: ['touch-logged'],
      consumes: ['coffee-brewed', 'dined-out'],
    },
  },
  {
    slug: 'care-log',
    name: 'Care Log',
    shortName: 'Care',
    description: 'Track meds and symptoms for someone you care for. Optional co-caregiver mesh. Records stay on the paired devices.',
    appKind: 'connected',
    icon: 'CL',
    accent: '#74A57F',
    category: 'health',
    port: 5223,
    intents: {
      provides: ['care-dose-given', 'care-symptom-noted', 'care-handover-noted'],
    },
  },
  {
    slug: 'site-visit',
    name: 'Site Visit',
    shortName: 'Visit',
    description: 'Offline inspection reports for tradespeople. Photos, signatures, PDF export — works underground and at site.',
    appKind: 'local',
    icon: 'SV',
    accent: '#5E7B5C',
    category: 'productivity',
    port: 5220,
    intents: { provides: ['visit-completed', 'incident-flagged'] },
  },
  {
    slug: 'lift',
    name: 'Lift',
    shortName: 'Lift',
    description:
      'A private strength coach that builds around goals, constraints, progress, and preferences.',
    appKind: 'local',
    icon: 'LF',
    accent: '#C24E1F',
    category: 'health-fitness',
    port: 5224,
    intents: {
      provides: [
        'workout-started',
        'set-logged',
        'workout-completed',
        'pr-broken',
        'training-load-updated',
        'deload-recommended',
        'training-plan-generated',
        'exercise-preference-updated',
        'coach-memory-updated',
        'vault-backup-status',
      ],
      consumes: [
        'sleep-logged',
        'nutrition-logged',
        'protein-target-hit',
        'hydration-logged',
        'caffeine-logged',
        'cycle-logged',
        'body-metrics-logged',
      ],
    },
  },
  // Slate v4 Phase 1 — engaging-mirror apps that produce data as a
  // byproduct of a fun first action. Emit observation-vocabulary
  // intents (counter.tapped, mood.color_picked, etc.) so Randomiser
  // can surface them on the home capstone.
  {
    slug: 'tap-counter',
    name: 'Tap Counter',
    shortName: 'Tap',
    description: 'Tap to count anything. Coffees, reps, people in a room. Big number, satisfying haptic.',
    appKind: 'local',
    icon: 'TC',
    accent: '#C97B2D',
    category: 'tools',
    port: 5226,
    intents: { provides: ['counter.tapped'] },
  },
  {
    slug: 'colour-of-day',
    name: 'Colour of the Day',
    shortName: 'Colour',
    description: 'One tap on a colour wheel for today. Mood as art. Builds a ribbon over time.',
    appKind: 'local',
    icon: 'CD',
    accent: '#7FB269',
    category: 'health',
    port: 5227,
    intents: { provides: ['mood.color_picked'] },
  },
  {
    slug: 'would-you-rather',
    name: 'Would You Rather',
    shortName: 'WYR',
    description: 'A new daily question. Two options, one tap. Builds a personal preference profile.',
    appKind: 'local',
    icon: 'WR',
    accent: '#3F8AA8',
    category: 'social',
    port: 5228,
    intents: { provides: ['preference.choice'] },
  },
  {
    slug: 'daily-puzzle',
    name: 'Daily Puzzle',
    shortName: 'Daily',
    description: 'One number puzzle a day. Same puzzle for everyone. Share your grid.',
    appKind: 'local',
    icon: 'DP',
    accent: '#4FA487',
    category: 'games',
    port: 5229,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'drawing-telephone',
    name: 'Drawing Telephone',
    shortName: 'DT',
    description: 'Pictionary meets Chinese Whispers. Mesh game for 2–6 players, one device each.',
    appKind: 'connected',
    icon: 'DT',
    accent: '#7E5B96',
    category: 'games',
    port: 5230,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'photo-a-day',
    name: 'Photo a Day',
    shortName: 'Photo',
    description: 'One photo per day. AI labels what you saw. Builds a visual diary.',
    appKind: 'local',
    icon: 'PD',
    accent: '#F0734A',
    category: 'creativity',
    port: 5231,
    intents: { provides: ['photo.labelled'] },
  },
  {
    slug: 'snap-and-forget',
    name: 'Snap and Forget',
    shortName: 'Snap',
    description: 'Photograph anything. AI labels it. Search by what was in it.',
    appKind: 'local',
    icon: 'SF',
    accent: '#4FA487',
    category: 'tools',
    port: 5232,
    intents: { provides: ['place.snapped'] },
  },
  {
    slug: 'reaction',
    name: 'Reaction',
    shortName: 'React',
    description: 'Wait for green, tap as fast as you can. Three-second hook. ms over time.',
    appKind: 'local',
    icon: 'RX',
    accent: '#2EAD64',
    category: 'games',
    port: 5233,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'memory-grid',
    name: 'Memory Grid',
    shortName: 'Memory',
    description: 'Card-flip pair-match. Grid grows with skill. Cognitive sharpness as a game.',
    appKind: 'local',
    icon: 'MG',
    accent: '#5C5BA3',
    category: 'games',
    port: 5234,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'sudoku',
    name: 'Sudoku',
    shortName: 'Sudoku',
    description: 'Algorithmic Sudoku. Infinite content. No ads. No nags. Ever.',
    appKind: 'local',
    icon: 'SU',
    accent: '#3F8AA8',
    category: 'games',
    port: 5235,
    intents: { provides: ['game.completed'] },
  },
  // Arcade v2 — six new games. Each is a first-party arcade entry
  // (curation.surface = 'arcade' in shippie.json) so they appear at
  // /arcade and not /apps. The CSP injection in
  // prepare-showcases.mjs + hooks.server.ts:runtimeAssetTarget covers
  // all six because they declare the arcade surface.
  {
    slug: 'five-letter',
    name: 'Five Letter',
    shortName: 'Five',
    description: 'Daily 5-letter word puzzle. Six guesses, three languages.',
    appKind: 'local',
    icon: 'FL',
    accent: '#4FA487',
    category: 'games',
    port: 5236,
    intents: { provides: ['game.completed', 'puzzle.cleared'] },
  },
  {
    slug: 'crossing',
    name: 'Crossing',
    shortName: 'Crossing',
    description: 'Hop a frog across road and river. Desktop fullscreen + keyboard, mobile swipe.',
    appKind: 'local',
    icon: 'CR',
    accent: '#4FA487',
    category: 'games',
    port: 5237,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'stack',
    name: 'Stack',
    shortName: 'Stack',
    description: 'Modern Tetris. Marathon, sprint, ultra modes. Keyboard-first on desktop.',
    appKind: 'local',
    icon: 'ST',
    accent: '#3F8AA8',
    category: 'games',
    port: 5238,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'lustre',
    name: 'Lustre',
    shortName: 'Lustre',
    description: 'Match-3 with cascade physics. Campaign, endless, daily challenge.',
    appKind: 'local',
    icon: 'LU',
    accent: '#C97B2D',
    category: 'games',
    port: 5239,
    intents: { provides: ['game.completed', 'puzzle.cleared'] },
  },
  {
    slug: 'chess',
    name: 'Chess',
    shortName: 'Chess',
    description: 'Chess vs computer or two-player local. PGN export, board flip.',
    appKind: 'local',
    icon: 'CH',
    accent: '#4FA487',
    category: 'games',
    port: 5240,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'bulwark',
    name: 'Bulwark',
    shortName: 'Bulwark',
    description: 'Tower defence. 6 tower types, 18-node upgrade tree, 20-wave campaign.',
    appKind: 'local',
    icon: 'BU',
    accent: '#4FA487',
    category: 'games',
    port: 5241,
    intents: { provides: ['game.completed', 'wave.cleared'] },
  },
  {
    slug: 'docklands',
    name: 'Docklands',
    shortName: 'Docklands',
    description: 'Isometric tower-defense survival. Build a dock maze, hold the Beacon, chase your best round.',
    appKind: 'local',
    icon: 'DL',
    accent: '#7FD4D0',
    category: 'games',
    // 2026-06-12 — promoted out of the private demo shelf: playable inside
    // the Arcade cabinet AND standalone (deliberately NOT in ARCADE_GAME_SLUGS,
    // so /run/docklands does not redirect into /arcade).
    visibility: 'public',
    surface: 'arcade',
    tier: 'arcade',
    port: 5263,
    intents: { provides: ['game.completed', 'wave.cleared'] },
  },
  // Arcade v3 — three new headliners: a word game, a fixed-shooter,
  // and a block puzzle. All first-party arcade entries.
  {
    slug: 'quartet',
    name: 'Quartet',
    shortName: 'Quartet',
    description: 'Group 16 words into 4 themed sets of 4. Daily puzzle, 30-day archive, share your solve.',
    appKind: 'local',
    icon: 'QT',
    accent: '#7E5B96',
    category: 'games',
    port: 5242,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'invaders',
    name: 'Invaders',
    shortName: 'Invaders',
    description: 'Fixed-shooter arcade. 11×5 alien formation, eroding bunkers, boss every 5 waves.',
    appKind: 'local',
    icon: 'IV',
    accent: '#3F8AA8',
    category: 'games',
    port: 5243,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'block-drop',
    name: 'Block Drop',
    shortName: 'Drop',
    description: '8x8 grid, 3 random shapes per round. Clear lines and 3x3 squares. Daily seed.',
    appKind: 'local',
    icon: 'BD',
    accent: '#F4B860',
    category: 'games',
    port: 5244,
    intents: { provides: ['game.completed'] },
  },
  // Arcade v4 — four classic-arcade additions: Snake, Bricks, Drift,
  // Maze. Each is solo + daily-seeded; mobile-first touch controls.
  {
    slug: 'snake',
    name: 'Snake',
    shortName: 'Snake',
    description: "Classic Snake. Eat apples, grow, don't bite yourself. Loop walls + daily seed + power-pellets.",
    appKind: 'local',
    icon: 'SN',
    accent: '#4FA487',
    category: 'games',
    port: 5245,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'bricks',
    name: 'Bricks',
    shortName: 'Bricks',
    description: 'Breakout-style brick smasher. Paddle bounces ball with angle, power-ups drop, 20 levels + endless.',
    appKind: 'local',
    icon: 'BR',
    accent: '#E84A2D',
    category: 'games',
    port: 5246,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'drift',
    name: 'Drift',
    shortName: 'Drift',
    description: 'Vector-style asteroid shooter. Rotate, thrust, fire, hyperspace. Daily-seed waves, synthwave skin.',
    appKind: 'local',
    icon: 'DR',
    accent: '#3CC44B',
    category: 'games',
    port: 5247,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'maze',
    name: 'Maze',
    shortName: 'Maze',
    description: 'Maze chase. Eat all the dots before the ghosts catch you. 4 distinct ghost AIs, power pellets, daily seed.',
    appKind: 'local',
    icon: 'MZ',
    accent: '#FFD66B',
    category: 'games',
    port: 5248,
    intents: { provides: ['game.completed'] },
  },
  {
    slug: 'wedding-demo',
    name: 'Charlotte & James',
    shortName: 'Wedding',
    description:
      'Private wedding day guide for guests: timeline, table search, menus, memories, travel info, and song requests. No login, offline-first.',
    appKind: 'local',
    icon: 'CJ',
    accent: '#C4956A',
    category: 'lifestyle',
    visibility: 'private',
    surface: 'archived',
    tier: 'private-flagship',
    port: 5256,
    intents: {
      provides: ['wedding.song-requested', 'wedding.table-searched', 'wedding.memory-uploaded'],
    },
  },
  {
    slug: 'wayfarer',
    name: 'wayfarer.',
    shortName: 'wayfarer.',
    description: 'Local-first travel companion — city guides, saves, day-by-day trips, all on your device.',
    appKind: 'connected',
    icon: 'WF',
    accent: '#c47a0a',
    category: 'travel',
    port: 5270,
    intents: {
      provides: ['place-pinned', 'trip-note', 'expense-logged'],
      consumes: ['dined-out', 'place-pinned'],
    },
    permissions: ['geolocation'],
  },
];

// Build the curated app list, then enrich each entry with its
// curation `surface` from the generated first-party manifest. Apps
// without a manifest entry default to `featured` so third-party
// additions or pre-manifest specs don't silently disappear.
import { curationFor } from '$lib/_generated/first-party-curation';
import type {
  CurationSurface as _CurationSurface,
  CurationTier as _CurationTier,
} from '$lib/_generated/first-party-curation';

export const curatedApps: ContainerApp[] = curatedAppSpecs
  .map(curatedApp)
  .filter((app) => !INTERNAL_ARCADE_GAME_SLUGS.has(app.slug))
  .map((app) => {
    const entry = curationFor(app.slug);
    return entry
      ? {
          ...app,
          surface: entry.surface,
          visibility: entry.visibility,
          tier: entry.tier,
          category: entry.category,
        }
      : app;
  });

/**
 * Curated apps filtered to a specific marketplace surface. Use this
 * over the raw `curatedApps` array when rendering surface-scoped
 * listings (/arcade, /labs).
 */
export function curatedAppsBySurface(surface: _CurationSurface): ContainerApp[] {
  return curatedApps.filter((app) => (app.visibility ?? 'public') === 'public' && (app.surface ?? 'featured') === surface);
}

/** Public, non-archived apps for the general Browse surface. */
export function publicBrowseApps(): ContainerApp[] {
  return curatedApps.filter((app) => (app.visibility ?? 'public') === 'public' && (app.surface ?? 'featured') !== 'archived');
}

export function curatedAppsByTier(tier: _CurationTier): ContainerApp[] {
  return curatedApps.filter((app) => (app.visibility ?? 'public') === 'public' && app.tier === tier);
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function labelForKind(kind: AppKind): ContainerApp['labelKind'] {
  if (kind === 'local') return 'Local';
  if (kind === 'cloud') return 'Cloud';
  return 'Connected';
}

export function accentForKind(kind: AppKind): string {
  if (kind === 'local') return '#74A57F';
  if (kind === 'cloud') return '#B6472D';
  return '#4E7C9A';
}

export function readPayloadTable(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return 'items';
  const table = (payload as Record<string, unknown>).table;
  return typeof table === 'string' && table.length > 0 ? table : 'items';
}

export function sectionTitle(section: ContainerSection): string {
  if (section === 'home') return 'Apps';
  if (section === 'create') return 'Create';
  if (section === 'access') return 'Access';
  return 'Your Data';
}

export function createReceiptFor(app: ContainerApp): AppReceipt {
  return createAppReceipt({
    appId: app.id,
    name: app.name,
    version: app.version,
    packageHash: app.packageHash,
    source: 'marketplace',
    domains: [new URL(app.standaloneUrl, 'https://shippie.app').href],
    kind: app.appKind,
    permissions: app.permissions.capabilities as unknown as Record<string, unknown>,
    ...(app.data ? { data: app.data } : {}),
  });
}

export function buildUpdateCard(
  app: ContainerApp,
  receipt: AppReceipt | undefined,
): UpdateCard | null {
  if (!receipt) return null;
  const receiptPermissions = permissionKeys(receipt.permissions);
  const appPermissions = permissionKeys(app.permissions.capabilities as unknown as Record<string, unknown>);
  const receiptDomains = networkDomainsFromCapabilities(receipt.permissions);
  const appDomains = networkDomainsFromCapabilities(app.permissions.capabilities as unknown as Record<string, unknown>);
  const dataCompatibility = assessDataPassportCompatibility(receipt.data, app.data);
  const card: UpdateCard = {
    app,
    receipt,
    versionChanged: receipt.version !== app.version,
    packageHashChanged: receipt.packageHash !== app.packageHash,
    permissionsChanged: JSON.stringify(receipt.permissions) !== JSON.stringify(app.permissions.capabilities),
    kindChanged: receipt.kind !== app.appKind,
    addedPermissions: appPermissions.filter((permission) => !receiptPermissions.includes(permission)),
    removedPermissions: receiptPermissions.filter((permission) => !appPermissions.includes(permission)),
    addedNetworkDomains: appDomains.filter((domain) => !receiptDomains.includes(domain)),
    removedNetworkDomains: receiptDomains.filter((domain) => !appDomains.includes(domain)),
    dataCompatibility,
    latestSecurityScore: app.trust?.security.score ?? null,
    latestPrivacyGrade: app.trust?.privacy.grade ?? null,
    containerEligibility: app.trust?.containerEligibility ?? null,
  };
  return isUserVisibleUpdate(card) ? card : null;
}

export function isUserVisibleUpdate(card: UpdateCard): boolean {
  const materialChange =
    card.permissionsChanged ||
    card.kindChanged ||
    card.addedPermissions.length > 0 ||
    card.removedPermissions.length > 0 ||
    card.addedNetworkDomains.length > 0 ||
    card.removedNetworkDomains.length > 0;
  const dataDeclared = Boolean(
    card.receipt.data?.family ||
    card.receipt.data?.schema ||
    card.app.data?.family ||
    card.app.data?.schema,
  );
  const dataNeedsReview = card.dataCompatibility.status !== 'same-schema' && dataDeclared;
  return materialChange || dataNeedsReview;
}

function permissionKeys(capabilities: Record<string, unknown>): string[] {
  return Object.keys(capabilities).filter((key) => capabilities[key] !== undefined).sort();
}

function networkDomainsFromCapabilities(capabilities: Record<string, unknown>): string[] {
  const network = capabilities.network;
  if (!network || typeof network !== 'object') return [];
  const allowedDomains = (network as { allowedDomains?: unknown }).allowedDomains;
  return Array.isArray(allowedDomains)
    ? allowedDomains.filter((domain): domain is string => typeof domain === 'string').sort()
    : [];
}

// ---------------------------------------------------------------------------
// Type guards + persistence
// ---------------------------------------------------------------------------

export function isPackageArchiveShape(value: unknown): value is { schema: string } {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as { schema?: string }).schema === 'shippie.archive.v1',
  );
}

export function isContainerApp(value: unknown): value is ContainerApp {
  if (!value || typeof value !== 'object') return false;
  const app = value as Partial<ContainerApp>;
  return Boolean(
    typeof app.id === 'string' &&
      typeof app.slug === 'string' &&
      typeof app.name === 'string' &&
      typeof app.packageHash === 'string' &&
      app.permissions,
  );
}

export function loadContainerState(storage: Storage): ContainerState | null {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ContainerState>;
    if (!Array.isArray(parsed.openAppIds) || !parsed.receiptsByApp || !parsed.rowsByApp) {
      return null;
    }
    return {
      openAppIds: parsed.openAppIds.filter((appId): appId is string => typeof appId === 'string'),
      importedApps: Array.isArray(parsed.importedApps)
        ? parsed.importedApps.filter(isContainerApp)
        : [],
      packageFilesByApp: normalizePackageFilesByApp(parsed.packageFilesByApp),
      receiptsByApp: parsed.receiptsByApp,
      rowsByApp: parsed.rowsByApp,
      intentGrants: parsed.intentGrants ?? {},
      transferGrants: parsed.transferGrants ?? {},
      dismissedInsightIds: parsed.dismissedInsightIds ?? {},
    };
  } catch {
    return null;
  }
}

export function createPackageFileCache(path: string, bytes: Uint8Array): PackageFileCache {
  const mimeType = mimeForPackagePath(path);
  const text = isTextMime(mimeType) ? new TextDecoder().decode(bytes) : undefined;
  return {
    mimeType,
    text,
    dataUrl: `data:${mimeType};base64,${bytesToBase64(bytes)}`,
  };
}

function normalizePackageFilesByApp(raw: unknown): Record<string, Record<string, PackageFileCache>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, Record<string, PackageFileCache>> = {};
  for (const [appId, files] of Object.entries(raw as Record<string, unknown>)) {
    if (!files || typeof files !== 'object') continue;
    const appFiles: Record<string, PackageFileCache> = {};
    for (const [path, value] of Object.entries(files as Record<string, unknown>)) {
      if (typeof value === 'string') {
        appFiles[path] = createTextPackageFileCache(path, value);
      } else if (isPackageFileCache(value)) {
        appFiles[path] = value;
      }
    }
    out[appId] = appFiles;
  }
  return out;
}

function createTextPackageFileCache(path: string, text: string): PackageFileCache {
  const mimeType = mimeForPackagePath(path);
  return {
    mimeType,
    text,
    dataUrl: `data:${mimeType};base64,${bytesToBase64(new TextEncoder().encode(text))}`,
  };
}

function isPackageFileCache(value: unknown): value is PackageFileCache {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<PackageFileCache>;
  return typeof file.mimeType === 'string' && typeof file.dataUrl === 'string';
}

function isTextMime(mimeType: string): boolean {
  return (
    mimeType.startsWith('text/') ||
    mimeType === 'application/javascript' ||
    mimeType === 'application/json' ||
    mimeType === 'image/svg+xml'
  );
}

function mimeForPackagePath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return 'application/octet-stream';
}

// ---------------------------------------------------------------------------
// Bytes <-> base64 (used by encrypted backup)
// ---------------------------------------------------------------------------

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

// ---------------------------------------------------------------------------
// Encrypted backup encode/decode
//
// PBKDF2-SHA256 → AES-GCM-256. 100k iterations, 16-byte salt, 12-byte IV,
// schema-versioned envelope so future cipher upgrades stay forward-compatible.
// ---------------------------------------------------------------------------

const BACKUP_ENVELOPE_SCHEMA = 'shippie.encrypted-backup.v1';
const PBKDF2_ITERATIONS = 100_000;

export interface BackupArchive {
  manifest: {
    schema: typeof SHIPPIE_BACKUP_SCHEMA;
    createdAt: string;
    encrypted: true;
    receipts: AppReceipt[];
    apps: Array<{ appId: string; packageHash: string; dataPath: string; settingsPath: string }>;
  };
  rowsByApp: Record<string, LocalRow[]>;
}

export interface BackupEnvelope {
  schema: typeof BACKUP_ENVELOPE_SCHEMA;
  algorithm: 'PBKDF2-SHA256+A256GCM';
  kdf: { iterations: number; salt: string };
  iv: string;
  ciphertext: string;
}

export async function encryptBackup(
  passphrase: string,
  archive: BackupArchive,
): Promise<BackupEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoder.encode(JSON.stringify(archive)),
    ),
  );
  return {
    schema: BACKUP_ENVELOPE_SCHEMA,
    algorithm: 'PBKDF2-SHA256+A256GCM',
    kdf: { iterations: PBKDF2_ITERATIONS, salt: bytesToBase64(salt) },
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
  };
}

export async function decryptBackup(
  passphrase: string,
  envelope: BackupEnvelope,
): Promise<BackupArchive> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: bytesToArrayBuffer(base64ToBytes(envelope.kdf.salt)),
      iterations: envelope.kdf.iterations ?? PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytesToArrayBuffer(base64ToBytes(envelope.iv)) },
    key,
    bytesToArrayBuffer(base64ToBytes(envelope.ciphertext)),
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as BackupArchive;
}

export function isBackupEnvelope(value: unknown): value is BackupEnvelope {
  if (!value || typeof value !== 'object') return false;
  const env = value as Partial<BackupEnvelope>;
  return Boolean(
    env.schema === BACKUP_ENVELOPE_SCHEMA &&
      env.kdf?.salt &&
      env.iv &&
      env.ciphertext,
  );
}
