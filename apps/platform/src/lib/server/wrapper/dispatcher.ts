/**
 * Maker-subdomain hostname dispatcher.
 *
 * Called from hooks.server.ts when the request hostname is a maker
 * subdomain (e.g. `chiwit.shippie.app`). Resolves the slug, runs the
 * private-app gate, dispatches `__shippie/*` routes locally, and
 * either reverse-proxies (wrap mode) or serves from R2 with HTMLRewriter
 * injection (static mode).
 *
 * Phase 5: this replaces the entire services/worker/ binary. One Worker
 * now serves shippie.app + all *.shippie.app traffic.
 */
import type { WrapperContext, WrapperEnv } from './env';
import { resolveAppSlug, resolveHostFull } from './routing';
import { loadAppMeta, loadWrapMeta, loadSuspension } from './platform-client';
import { PLATFORM_FRAME_ANCESTORS } from '../deploy/csp';
import { runAccessGate } from './router/access-gate';
import { proxyWrappedApp } from './router/proxy';
import { serveFromR2 } from './router/files';
import { recordAppVisit } from '../analytics/visit-record';
import { handleHealth } from './router/health';
import { handleMeta } from './router/meta';
import { handleManifest } from './router/manifest';
import { handleSw } from './router/sw';
import { handleAssetsManifest } from './router/assets';
import { handleSdk } from './router/sdk';
import { handleStorageShim } from './router/storage-shim';
import { handleIcon } from './router/icons';
import { handleSplash } from './router/splash';
import { handleAnalytics } from './router/analytics';
import { handleBeacon } from './router/beacon';
import { handleFeedback, handleFeedbackVote } from './router/feedback';
import { handleHandoff } from './router/handoff';
import {
  handlePushSubscribe,
  handlePushUnsubscribe,
  handlePushVapidKey
} from './router/push';
import { handleInstall } from './router/install';
import { handleLocalAsset, handleLocalScript } from './router/local';
import { handleRuntimeManifest } from './router/runtime-manifest';
import { handleYourData } from './router/your-data';
import { handleConnections } from './router/connections';
import {
  handleGroupChooser,
  handleGroupModerate
} from './router/group-moderate';
import { handleCheckpoint } from './router/checkpoints';
import { readSlugAliasRedirect } from '../slug-aliases';
import { publicAppPath } from '$lib/url-policy';

const TRACE_ID_HEADER = 'x-shippie-trace-id';

function mintTraceId(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface DispatchInput {
  request: Request;
  env: WrapperEnv;
  /** Cloudflare ExecutionContext.waitUntil — lets best-effort background work
   *  (anonymous visit recording) run after the response with zero serve latency. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

/**
 * Returns a Response when the request belongs to a maker-subdomain
 * (or otherwise resolvable maker host); returns null when the host is
 * a platform host and the request should fall through to SvelteKit.
 */
export async function dispatchMakerSubdomain(
  input: DispatchInput
): Promise<Response | null> {
  const { request, env } = input;

  // Try sync resolution first (subdomain). Custom-domain async lookup
  // happens inside resolveHostFull below.
  let slug = resolveAppSlug(request);
  let isCanonical = true;
  let canonicalDomain: string | undefined;

  if (!slug) {
    const resolved = await resolveHostFull(request, env.CACHE);
    if (!resolved) return null; // not a maker host
    slug = resolved.slug;
    isCanonical = resolved.isCanonical;
    canonicalDomain = resolved.canonicalDomain;
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const aliasTarget = await readSlugAliasRedirect(env.CACHE, slug);
  if (aliasTarget) {
    if (!path.startsWith('/__shippie/')) {
      const targetOrigin = env.PUBLIC_ORIGIN || 'https://shippie.app';
      const targetPath =
        path === '/'
          ? publicAppPath(aliasTarget)
          : `/${encodeURIComponent(aliasTarget)}${path}`;
      const target = new URL(targetPath, targetOrigin);
      target.search = url.search;
      return Response.redirect(target.toString(), 302);
    }
    slug = aliasTarget;
  }

  // Canonical-domain redirect (custom domains).
  if (!isCanonical && canonicalDomain) {
    const url = new URL(request.url);
    url.hostname = canonicalDomain;
    return Response.redirect(url.toString(), 301);
  }

  const incomingTrace = request.headers.get(TRACE_ID_HEADER);
  const traceId =
    incomingTrace && /^[a-zA-Z0-9-]{1,64}$/.test(incomingTrace)
      ? incomingTrace
      : mintTraceId();

  const ctx: WrapperContext = { request, env, slug, traceId };

  // Access gate — runs before wrap/static so private wrapped apps are
  // also gated. Skipped for /__shippie/*. meta + suspension are independent KV
  // reads consumed together by the gate — fetch them in one round-trip. This is
  // on every maker-subdomain request.
  const [meta, suspension] = await Promise.all([
    loadAppMeta(env.CACHE, slug),
    loadSuspension(env.CACHE, slug),
  ]);
  const gated = await runAccessGate(ctx, { meta, suspension });
  if (gated) return finalizeWrapperResponse(gated, ctx);

  // System routes are always platform-owned, never the maker's.
  if (path.startsWith('/__shippie/')) {
    const res = await dispatchWrapperSystemRoute(ctx, path);
    // WebSocket upgrade responses carry a runtime-only webSocket handle.
    // Cloning them through finalizeWrapperResponse would drop that handle.
    if (res?.status === 101) return res;
    if (res) return finalizeWrapperResponse(res, ctx);
    return finalizeWrapperResponse(
      Response.json(
        {
          error: 'not_found',
          message:
            'This __shippie/* route is not yet implemented in the current build.'
        },
        { status: 404 }
      ),
      ctx
    );
  }

  // Anonymous visit insight: record top-level document loads (both wrap and
  // R2 serves below) in the background — owner-excluded, never blocks serving.
  if (input.waitUntil) input.waitUntil(recordAppVisit(ctx));

  // Wrap mode → reverse proxy.
  const wrap = await loadWrapMeta(env.CACHE, slug);
  if (wrap) {
    return finalizeWrapperResponse(await proxyWrappedApp({ ctx, wrap }), ctx);
  }

  // Static maker app → R2.
  return finalizeWrapperResponse(await serveFromR2(ctx), ctx);
}

/**
 * Dispatch /__shippie/* paths. Returns null if no handler matches so
 * the caller can decide on the 404 shape.
 */
export async function dispatchWrapperSystemRoute(
  ctx: WrapperContext,
  path: string
): Promise<Response | null> {
  // exact-match handlers
  switch (path) {
    case '/__shippie/health':
      return handleHealth(ctx);
    case '/__shippie/meta':
      return handleMeta(ctx);
    case '/__shippie/manifest':
    case '/__shippie/manifest.json':
      return handleManifest(ctx);
    case '/__shippie/sw.js':
      return handleSw(ctx);
    case '/__shippie/assets.json':
      return handleAssetsManifest(ctx);
    case '/__shippie/sdk.js':
      return handleSdk(ctx);
    case '/__shippie/storage-shim.js':
      return handleStorageShim(ctx);
    case '/__shippie/local.js':
      return handleLocalScript(ctx);
    case '/__shippie/runtime-manifest.json':
      return handleRuntimeManifest(ctx);
    case '/__shippie/install':
      return handleInstall(ctx);
    case '/__shippie/install/phone':
      return handleInstall(ctx);
    case '/__shippie/feedback':
      return handleFeedback(ctx);
    case '/__shippie/analytics':
      return handleAnalytics(ctx);
    case '/__shippie/beacon':
      return handleBeacon(ctx);
    case '/__shippie/handoff':
      return handleHandoff(ctx);
    case '/__shippie/push/vapid-key':
      return handlePushVapidKey(ctx);
    case '/__shippie/push/subscribe':
      return handlePushSubscribe(ctx);
    case '/__shippie/push/unsubscribe':
      return handlePushUnsubscribe(ctx);
    case '/__shippie/data':
      return handleYourData(ctx);
    case '/__shippie/connections':
    case '/__shippie/connections.json':
      return handleConnections(ctx);
    case '/__shippie/group':
    case '/__shippie/group/':
      return handleGroupChooser(ctx);
  }

  // Pattern handlers
  // /__shippie/icons/{size}.png
  const iconMatch = path.match(/^\/__shippie\/icons\/([^/]+)$/);
  if (iconMatch) return handleIcon(ctx, iconMatch[1]!);

  // /__shippie/splash/{device}.png
  const splashMatch = path.match(/^\/__shippie\/splash\/([^/]+)$/);
  if (splashMatch) return handleSplash(ctx, splashMatch[1]!);

  // /__shippie/local/{asset}
  const localMatch = path.match(/^\/__shippie\/local\/([^/]+)$/);
  if (localMatch) return handleLocalAsset(ctx, localMatch[1]!);

  // /__shippie/feedback/{id}/vote
  const voteMatch = path.match(/^\/__shippie\/feedback\/([^/]+)\/vote$/);
  if (voteMatch) return handleFeedbackVote(ctx, voteMatch[1]!);

  // /__shippie/group/{id}/moderate
  const modMatch = path.match(/^\/__shippie\/group\/([^/]+)\/moderate$/);
  if (modMatch) return handleGroupModerate(ctx, modMatch[1]!);

  // /__shippie/signal/{roomId}
  const signalMatch = path.match(/^\/__shippie\/signal\/([^/]+)$/);
  if (signalMatch) {
    return handleSignal(ctx, signalMatch[1]!);
  }

  // /__shippie/checkpoints/{roomId}
  const checkpointMatch = path.match(/^\/__shippie\/checkpoints\/([^/]+)$/);
  if (checkpointMatch) return handleCheckpoint(ctx, checkpointMatch[1]!);

  return null;
}

async function handleSignal(ctx: WrapperContext, encodedRoomId: string): Promise<Response> {
  if (ctx.request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return Response.json({ error: 'expected_websocket_upgrade' }, { status: 400 });
  }

  let roomId = '';
  try {
    roomId = decodeURIComponent(encodedRoomId);
  } catch {
    return Response.json({ error: 'invalid_room_id' }, { status: 400 });
  }
  if (!roomId || roomId.length > 256) {
    return Response.json({ error: 'invalid_room_id' }, { status: 400 });
  }

  const signalRoom = ctx.env.SIGNAL_ROOM;
  if (!signalRoom) {
    return Response.json({ error: 'signal_room_unavailable' }, { status: 503 });
  }

  const id = signalRoom.idFromName(roomId);
  // workers-types Request/Response collide with DOM types here.
  // Runtime call is fine; the cast escapes the type collision.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (signalRoom.get(id) as any).fetch(ctx.request) as Response;
}

/**
 * Apply per-app CSP from KV + standard hardening headers + trace echo.
 */
export async function finalizeWrapperResponse(
  res: Response,
  ctx: WrapperContext
): Promise<Response> {
  // Headers may be immutable on certain Response subclasses (e.g.
  // Response.redirect()). Clone via a new Response so we can mutate.
  const out = new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  });

  if (!out.headers.has(TRACE_ID_HEADER)) {
    out.headers.set(TRACE_ID_HEADER, ctx.traceId);
  }

  if (!out.headers.has('content-security-policy')) {
    const appCsp = await ctx.env.CACHE.get(`apps:${ctx.slug}:csp`);
    out.headers.set(
      'content-security-policy',
      appCsp ??
        `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors ${PLATFORM_FRAME_ANCESTORS}; base-uri 'self'`
    );
  }
  if (!out.headers.has('x-content-type-options')) {
    out.headers.set('x-content-type-options', 'nosniff');
  }
  // NOTE: x-frame-options is deliberately NOT set. XFO has no cross-origin
  // allow-list (DENY blocked the Shippie Dock from framing maker apps), so
  // framing is governed by the CSP frame-ancestors directive above, which
  // permits only the platform Dock origins.
  if (!out.headers.has('referrer-policy')) {
    out.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  }

  return out;
}
