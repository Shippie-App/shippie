/**
 * Container bridge — handler factory.
 *
 * Builds the per-app `handlers` map passed to `ContainerBridgeHost`. The
 * factory accepts mutators (insertRow, queryRows, storageUsage) so the
 * Svelte component can keep its `$state` reactive while the handler
 * shapes live in pure code.
 *
 * Phase A1 keeps the existing capability surface: app.info, db.insert,
 * db.query, storage.getUsage, feedback.open, analytics.track. Future
 * phases attach more capabilities here without touching the .svelte file:
 *   A2  → intent.provide / intent.consume   ✅ landed
 *   A5  → data.openPanel                    ✅ landed
 *   B4  → feel.texture                      ✅ landed
 *   B1  → ai.run                            ✅ landed
 *
 * ── Bridge protocol stability ─────────────────────────────────────────
 * Every postMessage envelope carries `protocol: 'shippie.bridge.v1'`.
 * The v1 protocol is **append-only**:
 *
 *   - New capabilities and methods may be added without breaking
 *     existing message shapes.
 *   - Existing fields keep their semantics. A stale iframe shell from
 *     before a deploy will continue to talk to the new container fine
 *     — it might be missing a newly-added feature, but no message
 *     shape it knows about will be rejected.
 *
 * Breaking changes bump the protocol to `shippie.bridge.v2` with
 * explicit coexistence: handlers route on the protocol field and keep
 * v1 handlers alive for at least one full release cycle. Deliberate,
 * documented decision — never a silent regression.
 *
 * The marketplace SW caches showcase shells (see
 * apps/platform/src/routes/__shippie-pwa/sw.js/+server.ts) under a
 * deploy-versioned cache name. Old caches drop on activate. A user on
 * the old SW between deploy and update-banner-tap continues to see v1
 * messages, which keep working because of this guarantee.
 */

import type { BridgeHandler } from '@shippie/container-bridge';
import { readPayloadTable, type AppSpaceContext, type ContainerApp, type LocalRow } from './state';
import type { IntentRegistration } from './intent-registry';
import type { AiRunRequest, AiRunResult, AiTask } from './ai-worker-client';
import type { Insight } from '@shippie/agent';
import { crossAppEnabled } from './cross-app-config';

/**
 * Public surface of `apps.list` — the subset of ContainerApp visible
 * to a calling iframe. Slug + name + intents + label only; never the
 * package hash, the maker id, or other identity-leaking fields.
 */
export interface AppsListEntry {
  slug: string;
  name: string;
  shortName: string;
  description: string;
  labelKind: ContainerApp['labelKind'];
  provides: readonly string[];
  consumes: readonly string[];
}

export interface IntentRequestResult {
  /** Where the data came from. Empty when no provider matched or permission denied. */
  provider: { appId: string; appSlug: string; appName: string } | null;
  /** Rows the provider exposes for this intent. */
  rows: LocalRow[];
  /** Set when no provider matched, permission denied, or grant pending. */
  reason?: 'no_provider' | 'permission_denied' | 'permission_not_yet_granted' | 'cross-app-disabled';
}

/**
 * Public surface of a `data.transferDrop` acceptor — what a source
 * iframe sees when the container responds to `transferDrop.starting`.
 * Only what's needed to render a drop overlay; never internal app ids.
 */
export interface TransferAcceptor {
  slug: string;
  name: string;
  kinds: readonly string[];
}

/**
 * Result of starting a transfer. Source iframe uses `acceptors` to
 * decide whether to show a drop indicator; if empty there's nowhere
 * eligible to drop.
 */
export interface TransferStartResult {
  kind: string;
  acceptors: TransferAcceptor[];
}

/**
 * Result of committing a transfer to a specific target. Mirrors the
 * intent-grant flow: when the user hasn't yet granted source→target
 * delivery, the container queues a prompt and returns
 * `permission_not_yet_granted` so the source iframe can show a "Pending
 * confirmation" hint.
 */
export interface TransferCommitResult {
  delivered: boolean;
  target: { slug: string; name: string } | null;
  reason?:
    | 'no_target'
    | 'kind_not_accepted'
    | 'permission_not_yet_granted'
    | 'permission_denied';
}

export interface AnalyticsTrackResult {
  accepted: boolean;
  mode: 'aggregate-only';
  persisted: boolean;
  reason?:
    | 'analytics_unavailable'
    | 'invalid_event'
    | 'network_error'
    | 'unknown_app'
    | 'rate_limited'
    | 'arcade_no_tracking';
  ingested?: number;
}

export interface AppHandlerContext {
  appId: string;
  app: ContainerApp;
  spaceContext?: AppSpaceContext | null;
  /**
   * Insert a row into the app's local namespace. Returns the row that
   * was written (with id + createdAt). The Svelte component supplies
   * this; the factory stays pure.
   */
  insertRow: (appId: string, payload: unknown) => LocalRow;
  /**
   * Ensure a local-db table exists for the app. The current container
   * row store is schemaless, so this is mostly an acknowledgement for
   * static showcase apps that call `shippie.local.db.create(...)` before
   * inserting rows.
   */
  createTable?: (appId: string, payload: unknown) => { created: true; table: string };
  /**
   * Patch one local-db row by id.
   */
  updateRow?: (appId: string, payload: unknown) => { updated: boolean };
  /**
   * Delete one local-db row by id.
   */
  deleteRow?: (appId: string, payload: unknown) => { deleted: boolean };
  /**
   * Read the app's namespace, optionally filtered by `payload.table`.
   */
  queryRows: (appId: string, payload: unknown) => { rows: LocalRow[] };
  /**
   * Coarse storage-usage reporter for the Your Data panel.
   */
  storageUsage: (appId: string) => { rows: number; bytes: number };
  /**
   * Resolve a cross-app intent request. The Svelte component supplies
   * this so it can wrap the registry + permission grant flow + data
   * fetch in reactive runes.
   */
  consumeIntent: (
    consumerAppId: string,
    intent: string,
  ) => Promise<IntentRequestResult>;
  /**
   * Return the apps that consume an intent the current app provides.
   */
  consumersFor: (intent: string) => IntentRegistration[];
  /**
   * Open the container's Your Data overlay scoped to this app. The
   * overlay shows storage usage, backup/restore, transfer, and
   * delete-app-data — the same surface as the wrapper-level panel, but
   * hosted by the container so iframe apps reach it through the bridge.
   */
  dataOpenPanel: (appId: string) => { opened: true };
  /**
   * Fire a built-in sensory texture by name on the container's engine.
   * The router validates the name and returns whether the fire was
   * accepted; iframe apps never get a custom-texture registration path.
   */
  fireTexture: (name: string) =>
    | { fired: true; name: string }
    | { fired: false; reason: 'unknown_texture' };
  /**
   * Route an `ai.run` request to the container's AI Web Worker. The
   * worker owns model loading, backend selection, and edge fallback;
   * iframe apps just call `shippie.ai.run({ task, input })`.
   */
  runAi: (req: AiRunRequest) => Promise<AiRunResult>;
  /**
   * Forward the rows the provider published for an intent to all
   * granted consumer iframes. Called by the `intent.provide` handler
   * once the provider's broadcast payload is validated.
   */
  broadcastIntent: (
    providerAppId: string,
    intent: string,
    rows: readonly unknown[],
  ) => { delivered: number };
  /**
   * Optional tap for the platform-side `/today` cross-app summary.
   * The host wires this to `recordIntents` from `lib/intent-store`.
   * Records to IndexedDB on the user's device — never the server.
   * Best-effort; a missing implementation or a write error must not
   * break the cross-app fan-out (the broadcast already fired).
   */
  recordIntentForToday?: (
    providerAppId: string,
    intent: string,
    rows: readonly unknown[],
  ) => void;
  /**
   * Resolve `apps.list` for the calling app. Container scopes the
   * result to apps whose intents overlap the caller's declared
   * provides/consumes. Apps with no overlap are excluded — the list
   * never returns the user's full installed-app set, so it can't be
   * used as a cross-iframe fingerprint.
   */
  listOverlappingApps: (callerAppId: string) => AppsListEntry[];
  /**
   * Resolve `agent.insights` for the calling app. Container enforces
   * the source-data invariant: an insight is only returned if every
   * input row in its provenance belongs to a namespace the caller
   * has read access to (its own slug or a granted intent).
   */
  insightsForApp: (callerAppId: string) => readonly Insight[];
  /**
   * Start a transfer drop. Container looks up acceptors whose declared
   * `acceptsTransfer.kinds` includes the source's announced kind,
   * forwards the preview to those iframes so they can light up drop
   * zones, and returns the eligible-acceptor list so the source can
   * decide whether to bother showing a drag indicator.
   */
  startTransferDrop: (
    sourceAppId: string,
    kind: string,
    preview: unknown,
  ) => TransferStartResult;
  /**
   * Commit a transfer drop. The source iframe specifies which target
   * (`targetSlug`) it picked; the container delivers the payload to
   * that target if the kind is accepted AND the user has granted the
   * source→target pair. First-time deliveries enqueue a permission
   * prompt and resolve once the user accepts (delivered) or declines
   * (`permission_denied`). Synchronous resolution is allowed when the
   * grant already exists or the kind isn't accepted at all.
   */
  commitTransferDrop: (
    sourceAppId: string,
    targetSlug: string,
    kind: string,
    payload: unknown,
  ) => TransferCommitResult | Promise<TransferCommitResult>;
  /**
   * Persist or forward aggregate-only analytics for iframe apps. The
   * handler is optional for unit tests, but production/container code
   * supplies it so `analytics.track` is not a fake acknowledgement.
   */
  trackAnalytics?: (
    appId: string,
    payload: unknown,
  ) => AnalyticsTrackResult | Promise<AnalyticsTrackResult>;
}

export type AppHandlers = Record<string, BridgeHandler>;

export function createAppHandlers(ctx: AppHandlerContext): AppHandlers {
  const { appId, app } = ctx;
  return {
    'app.info': () => ({
      appId,
      slug: app.slug,
      name: app.name,
      mode: 'container' as const,
      standaloneUrl: app.standaloneUrl,
      space: ctx.spaceContext ?? undefined,
    }),
    'db.insert': ({ payload, method }) => {
      if (method === 'create') {
        return ctx.createTable?.(appId, payload) ?? { created: true, table: readPayloadTable(payload) };
      }
      if (method === 'update') {
        if (!ctx.updateRow) throw new Error('db.update is not available in this container.');
        return ctx.updateRow(appId, payload);
      }
      if (method === 'delete') {
        if (!ctx.deleteRow) throw new Error('db.delete is not available in this container.');
        return ctx.deleteRow(appId, payload);
      }
      return ctx.insertRow(appId, payload);
    },
    'db.query': ({ payload, method }) => {
      const result = ctx.queryRows(appId, payload);
      if (method === 'count') return { count: result.rows.length };
      if (method === 'search') return { rows: searchLocalDbRows(result.rows, payload) };
      if (method === 'vectorSearch') return { rows: vectorSearchLocalDbRows(result.rows, payload) };
      if (method === 'export') return { table: readPayloadTable(payload), rows: result.rows };
      if (method === 'lastBackup') return null;
      return result;
    },
    'storage.getUsage': () => ctx.storageUsage(appId),
    'feedback.open': ({ payload }) => ({
      opened: true,
      appId,
      received: payload,
    }),
    'analytics.track': ({ payload }) => {
      // Arcade purity: games published to /arcade promise the user
      // "no tracking". Reject analytics.track regardless of whether
      // the host has wired a trackAnalytics handler — defence-in-depth
      // against a maker who ships through analytics SDKs the static
      // scanner happened to miss. First-party arcade games inherit
      // their surface from `_generated/first-party-curation.ts` via
      // `state.ts`; third-party arcade apps inherit it from the D1
      // `apps.surface` column when their ContainerApp is constructed.
      if (app.surface === 'arcade') {
        return {
          accepted: false,
          mode: 'aggregate-only' as const,
          persisted: false,
          reason: 'arcade_no_tracking' as const,
        };
      }
      return ctx.trackAnalytics
        ? ctx.trackAnalytics(appId, payload)
        : {
            accepted: false,
            mode: 'aggregate-only' as const,
            persisted: false,
            reason: 'analytics_unavailable' as const,
          };
    },
    // Phase A2 — cross-app intents.
    //
    // intent.consume — caller asks "give me data for intent X". The
    // contract has already verified the caller declared `consumes: [X]`
    // (assertCapabilityAllowed in the bridge runs first). The container
    // looks up providers, prompts the user the first time, and returns
    // the provider's rows.
    'intent.consume': async ({ payload }) => {
      // Cross-app gate: when off, resolve immediately with the disabled shape
      // so SDK callers never reject and no prompt is ever queued.
      if (!crossAppEnabled()) {
        return {
          provider: null,
          rows: [],
          reason: 'cross-app-disabled' as const,
        } satisfies IntentRequestResult;
      }
      const intent = readPayloadIntent(payload);
      if (!intent) {
        return {
          provider: null,
          rows: [],
          reason: 'no_provider' as const,
        } satisfies IntentRequestResult;
      }
      return ctx.consumeIntent(appId, intent);
    },
    // intent.provide — caller declares it'll produce data for intent X.
    // The contract has verified the caller declared `provides: [X]`. The
    // payload may include `rows` — when it does, we broadcast them to
    // every granted consumer iframe so cross-app flows fire in real time.
    'intent.provide': ({ payload }) => {
      // Cross-app gate: when off, skip broadcast entirely and return a
      // zeroed success shape so SDK callers don't fail.
      if (!crossAppEnabled()) {
        const intent = readPayloadIntent(payload);
        return {
          intent: intent ?? null,
          registered: false,
          consumerCount: 0,
          rowsBroadcast: 0,
          delivered: 0,
        };
      }
      const intent = readPayloadIntent(payload);
      const consumers = intent ? ctx.consumersFor(intent) : [];
      const rows = readPayloadRows(payload);
      let delivered = 0;
      if (intent && rows.length > 0) {
        delivered = ctx.broadcastIntent(appId, intent, rows).delivered;
        // Tap the broadcast for the platform-side `/today` summary.
        // IndexedDB-backed; never reaches a Shippie server. Best-effort
        // — a write failure must not break the cross-app fan-out.
        ctx.recordIntentForToday?.(appId, intent, rows);
      }
      return {
        intent: intent ?? null,
        registered: Boolean(intent),
        consumerCount: consumers.length,
        rowsBroadcast: rows.length,
        delivered,
      };
    },
    // Phase A5 — open the container's Your Data overlay for this app.
    // The contract permits this for every iframe app (no permission
    // gate); the container decides how to render. The handler returns
    // an acknowledgement so the iframe knows the overlay was triggered.
    'data.openPanel': () => ctx.dataOpenPanel(appId),
    // Phase B4 — fire one of the 9 built-in sensory textures. The
    // router validates the name and silently no-ops if the name is
    // unknown so a misspelled preset doesn't crash the iframe app.
    'feel.texture': ({ payload }) => {
      const name = readPayloadName(payload);
      if (!name) return { fired: false, reason: 'missing_name' as const };
      return ctx.fireTexture(name);
    },
    // Phase B1 — run a local AI task through the container's worker.
    // This is intentionally ambient for iframe apps: the caller only
    // submits data it already owns, inference stays device-local, and
    // unavailable devices get a controlled no-op result. The worker
    // handles backend selection (WebNN→WebGPU→WASM) and model loading.
    'ai.run': async ({ payload }) => {
      const req = readAiRunPayload(payload);
      if (!req) {
        throw new Error('ai.run requires payload { task, input }');
      }
      return ctx.runAi(req);
    },
    // Phase P1A.1 — apps.list. Universal capability, but the result
    // is scoped to overlapping apps in the host. See container's
    // listOverlappingApps for the filter logic.
    'apps.list': () => ({ apps: ctx.listOverlappingApps(appId) }),
    // Phase P1A.2 — agent.insights. Universal at the contract; the
    // host filters insights by source-data provenance.
    'agent.insights': () => ({ insights: ctx.insightsForApp(appId) }),
    // Phase P1A.3 — data.transferDrop. Universal at the contract; the
    // host enforces kind-match (registry) and per-source-target grant
    // (the user prompt mirrors the intent-grant flow).
    //
    // Two methods on this single capability:
    //   `transferDrop.starting` — broadcast preview to acceptors of the
    //   announced kind. Source uses the returned acceptor list to
    //   decide whether to show a drop indicator.
    //   `transferDrop.commit`   — actually deliver payload to a single
    //   target the source picked. Container queues a permission prompt
    //   on first delivery from this source→target pair.
    'data.transferDrop': async ({ payload, method }) => {
      // Cross-app gate: when off, resolve immediately with the disabled shape
      // so no prompt is ever queued and SDK callers receive a calm result.
      if (!crossAppEnabled()) {
        if (method === 'commit') {
          return { ok: false as const, reason: 'cross-app-disabled' as const };
        }
        // starting (preview broadcast): no acceptors, nothing lights up.
        // Include `kind` to honour the TransferStartResult contract.
        return { kind: readPayloadKind(payload) ?? '', acceptors: [] as TransferAcceptor[] };
      }
      const kind = readPayloadKind(payload);
      if (!kind) {
        return {
          delivered: false,
          target: null,
          reason: 'no_target' as const,
        } satisfies TransferCommitResult;
      }
      if (method === 'commit') {
        const targetSlug = readPayloadTargetSlug(payload);
        if (!targetSlug) {
          return {
            delivered: false,
            target: null,
            reason: 'no_target' as const,
          } satisfies TransferCommitResult;
        }
        const dropPayload = (payload as Record<string, unknown> | null)?.payload;
        return ctx.commitTransferDrop(appId, targetSlug, kind, dropPayload);
      }
      // Default method: starting (preview broadcast). The bridge wraps
      // the iframe message at `method` — we accept both the literal
      // 'starting' and any non-commit method as a "broadcast" signal so
      // the SDK doesn't have to special-case the verb.
      const preview = (payload as Record<string, unknown> | null)?.preview ?? null;
      return ctx.startTransferDrop(appId, kind, preview);
    },
  };
}

function readPayloadKind(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).kind;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readPayloadTargetSlug(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).targetSlug;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

const VALID_AI_TASKS = new Set<AiTask>([
  'classify',
  'embed',
  'sentiment',
  'moderate',
  'vision',
  'summarise',
  'generate',
  'translate',
]);

function readAiRunPayload(payload: unknown): AiRunRequest | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const task = typeof obj.task === 'string' ? obj.task : '';
  if (!VALID_AI_TASKS.has(task as AiTask)) return null;
  return {
    task: task as AiTask,
    input: obj.input,
    options: typeof obj.options === 'object' && obj.options !== null
      ? (obj.options as Record<string, unknown>)
      : undefined,
  };
}

function readPayloadName(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).name;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readPayloadIntent(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).intent;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readPayloadRows(payload: unknown): unknown[] {
  if (!payload || typeof payload !== 'object') return [];
  const rows = (payload as Record<string, unknown>).rows;
  return Array.isArray(rows) ? rows : [];
}

// ---------------------------------------------------------------------------
// Pure mutators that the Svelte component wraps with reactive state.
//
// The Svelte component calls these from inside its `$state` closures so
// the reactive store updates correctly. The factory above takes the
// reactive-aware versions; tests can call these directly with plain objects.
// ---------------------------------------------------------------------------

export function buildLocalRow(
  appId: string,
  appSlug: string,
  payload: unknown,
  existingRowCount: number,
): LocalRow {
  const record = readPayloadValue(payload);
  const id = readRecordId(record) ?? `${appSlug || 'app'}_${existingRowCount + 1}`;
  return {
    id,
    table: readPayloadTable(payload),
    payload: record,
    createdAt: new Date().toISOString(),
  };
}

export function filterRowsByTable(rows: LocalRow[], payload: unknown): LocalRow[] {
  const table = readPayloadTable(payload);
  return rows.filter((row) => row.table === table);
}

export function queryLocalDbRows(rows: LocalRow[], payload: unknown): LocalRow[] {
  const opts = readQueryOptions(payload);
  let matches = filterRowsByTable(rows, payload).filter((row) => matchesWhere(readRowRecord(row), opts.where));
  if (opts.orderBy) matches = sortRows(matches, opts.orderBy);
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? matches.length;
  return matches.slice(offset, offset + limit);
}

export function updateLocalDbRow(
  rows: LocalRow[],
  payload: unknown,
): { rows: LocalRow[]; updated: boolean } {
  const table = readPayloadTable(payload);
  const id = readPayloadId(payload);
  const patch = readPayloadPatch(payload);
  if (!id || !patch) return { rows, updated: false };
  let updated = false;
  const nextRows = rows.map((row) => {
    if (row.table !== table || row.id !== id) return row;
    updated = true;
    const record = readRowRecord(row);
    return {
      ...row,
      payload: {
        ...record,
        ...patch,
        id,
      },
    };
  });
  return { rows: nextRows, updated };
}

export function deleteLocalDbRow(
  rows: LocalRow[],
  payload: unknown,
): { rows: LocalRow[]; deleted: boolean } {
  const table = readPayloadTable(payload);
  const id = readPayloadId(payload);
  if (!id) return { rows, deleted: false };
  const nextRows = rows.filter((row) => row.table !== table || row.id !== id);
  return { rows: nextRows, deleted: nextRows.length !== rows.length };
}

export function computeStorageUsage(rows: LocalRow[]): { rows: number; bytes: number } {
  return {
    rows: rows.length,
    bytes: JSON.stringify(rows).length,
  };
}

function readPayloadValue(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return payload;
  const value = (payload as Record<string, unknown>).value;
  return value && typeof value === 'object' ? value : payload;
}

function readPayloadId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).id;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

function readPayloadPatch(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).patch;
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readRecordId(record: unknown): string | null {
  if (!record || typeof record !== 'object') return null;
  const value = (record as Record<string, unknown>).id;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

function readRowRecord(row: LocalRow): Record<string, unknown> {
  return row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? (row.payload as Record<string, unknown>)
    : {};
}

function readQueryOptions(payload: unknown): {
  where?: Record<string, unknown>;
  orderBy?: Record<string, 'asc' | 'desc'>;
  limit?: number;
  offset?: number;
} {
  if (!payload || typeof payload !== 'object') return {};
  const record = payload as Record<string, unknown>;
  const opts = record.opts && typeof record.opts === 'object'
    ? (record.opts as Record<string, unknown>)
    : record;
  return {
    where: opts.where && typeof opts.where === 'object' && !Array.isArray(opts.where)
      ? (opts.where as Record<string, unknown>)
      : undefined,
    orderBy: opts.orderBy && typeof opts.orderBy === 'object' && !Array.isArray(opts.orderBy)
      ? (opts.orderBy as Record<string, 'asc' | 'desc'>)
      : undefined,
    limit: typeof opts.limit === 'number' ? opts.limit : undefined,
    offset: typeof opts.offset === 'number' ? opts.offset : undefined,
  };
}

function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      const ops = expected as Record<string, unknown>;
      const value = row[key];
      if (value === undefined) return false;
      if ('gte' in ops && Number(value) < Number(ops.gte)) return false;
      if ('lte' in ops && Number(value) > Number(ops.lte)) return false;
      if ('gt' in ops && Number(value) <= Number(ops.gt)) return false;
      if ('lt' in ops && Number(value) >= Number(ops.lt)) return false;
      return true;
    }
    return row[key] === expected;
  });
}

function sortRows(rows: LocalRow[], orderBy: Record<string, 'asc' | 'desc'>): LocalRow[] {
  const [key, dir] = Object.entries(orderBy)[0] ?? [];
  if (!key) return rows;
  return [...rows].sort((a, b) => compareValues(readRowRecord(a)[key], readRowRecord(b)[key]) * (dir === 'desc' ? -1 : 1));
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function searchLocalDbRows(rows: LocalRow[], payload: unknown): LocalRow[] {
  const query = payload && typeof payload === 'object'
    ? (payload as Record<string, unknown>).query
    : '';
  const needle = typeof query === 'string' ? query.toLowerCase() : '';
  if (!needle) return rows;
  return rows.filter((row) =>
    Object.values(readRowRecord(row)).some((value) =>
      value != null && String(value).toLowerCase().includes(needle),
    ),
  );
}

function vectorSearchLocalDbRows(rows: LocalRow[], payload: unknown): Array<LocalRow & { score: number }> {
  const vector = payload && typeof payload === 'object'
    ? (payload as Record<string, unknown>).vector
    : null;
  const opts = payload && typeof payload === 'object'
    ? ((payload as Record<string, unknown>).opts as Record<string, unknown> | undefined)
    : undefined;
  const target = Array.isArray(vector) ? vector.map(Number) : [];
  const column = typeof opts?.column === 'string' ? opts.column : 'embedding';
  const limit = typeof opts?.limit === 'number' ? opts.limit : 10;
  return rows
    .map((row) => ({ ...row, score: cosine(target, toNumberArray(readRowRecord(row)[column])) }))
    .filter((row) => Number.isFinite(row.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function toNumberArray(value: unknown): number[] {
  if (Array.isArray(value)) return value.map(Number);
  return [];
}

function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return Number.NaN;
  let dot = 0;
  let an = 0;
  let bn = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    an += av * av;
    bn += bv * bv;
  }
  return dot / (Math.sqrt(an) * Math.sqrt(bn));
}
