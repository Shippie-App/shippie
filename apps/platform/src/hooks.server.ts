/**
 * Request entry point for the SvelteKit Worker.
 *
 * Hostname routing in v0:
 *   - `next.shippie.app`   → SvelteKit platform (canary)
 *   - `shippie.app`         → SvelteKit platform (post-cutover)
 *   - `*.shippie.app`       → maker app subdomain — wrapper dispatcher
 *   - `ai.shippie.app`      → separately-deployed AI app (NOT this Worker; CF Pages)
 *
 * Phase 5: maker subdomain branch invokes the wrapper dispatcher
 * (lifted from services/worker/) to serve R2 files with HTMLRewriter
 * injection, reverse-proxy wrap-mode apps, and dispatch __shippie/*
 * routes. The platform↔worker HMAC boundary is gone — one Worker now
 * serves shippie.app + all *.shippie.app traffic.
 */
import type { Handle } from '@sveltejs/kit';
import { createLucia } from '$server/auth/lucia';
import { touchSessionContext } from '$server/auth/session-context';
import { ownerCookieName, signOwnerMarker, OWNER_TTL_SECONDS } from '$server/analytics/owner-marker';
import {
  dispatchMakerSubdomain,
  dispatchWrapperSystemRoute,
  finalizeWrapperResponse,
} from '$server/wrapper/dispatcher';
import type { WrapperContext } from '$server/wrapper/env';
import {
  canonicalShowcaseSlug,
  canonicalShowcaseTarget,
  containerSlugForRequest,
  isFirstPartyShowcase,
} from '$lib/showcase-slugs';
import { curationFor } from '$lib/_generated/first-party-curation';
import { buildArcadeCsp } from '$lib/curation/arcade-csp';
import { withShippieRuntimeCsp } from '$lib/trust-ledger/runtime-csp';
import { SHELL_APP_SLUG } from '$lib/util/shippie-shell';

const PLATFORM_HOSTS = new Set([
  'next.shippie.app',
  'shippie.app',
  'www.shippie.app',
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
]);

const LOCAL_PLATFORM_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

// First-party showcase apps are bundled into apps/platform/static/__shippie-run/
// at build time by scripts/prepare-showcases.mjs. Hitting
// <slug>.shippie.app rewrites to the apex /<slug> focused shell; the
// shell iframes internal /__shippie-run/<slug>/ runtime assets. Maker apps
// (everything else under *.shippie.app) still flow through the wrapper dispatcher.
//
// First-party showcase slug list lives in `$lib/showcase-slugs` so
// the marketplace server load can read the same source of truth.

import { isolatedDropIdFromHost, isolatedDropIdFromPath, serveDrop } from '$server/drops/service';

const baseHandle: Handle = async ({ event, resolve }) => {
  const hostname = event.url.hostname;

  // Drops — serve isolated drop artefacts from drops.shippie.app before SvelteKit routing.
  const isolatedDropId =
    isolatedDropIdFromHost(hostname) ?? isolatedDropIdFromPath(hostname, event.url.pathname);
  if (isolatedDropId) {
    if (!event.platform?.env?.DB || !event.platform.env.APPS) {
      return new Response('Platform bindings unavailable.', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    return serveDrop({
      db: event.platform.env.DB,
      r2: event.platform.env.APPS,
      kv: event.platform.env.CACHE,
      id: isolatedDropId,
      request: event.request,
    });
  }

  // Maker app subdomains — dispatch into the wrapper.
  if (
    hostname.endsWith('.shippie.app') &&
    !PLATFORM_HOSTS.has(hostname) &&
    hostname !== 'ai.shippie.app'
  ) {
    // First-party showcase: <slug>.shippie.app/* redirects to the
    // canonical apex /<slug> surface. System routes stay on the
    // subdomain and use the same wrapper route handlers as maker apps,
    // so /__shippie/data, /__shippie/analytics, /__shippie/install,
    // and friends work before/after the apex handoff.
    //
    // We tried serving app assets via
    // ASSETS.fetch from the subdomain context, but the binding refuses
    // cross-host fetches and synthesises a 522. A 302 keeps URLs
    // working — the address bar just changes from <slug>.shippie.app
    // to shippie.app/<slug> for roots and nested paths.
    // Subdomain hygiene is acceptable;
    // 522s aren't.
    const subdomain = hostname.slice(0, -'.shippie.app'.length);
    if (isFirstPartyShowcase(subdomain)) {
      const showcaseTarget = canonicalShowcaseTarget(subdomain);
      const showcaseSlug = showcaseTarget.slug;
      if (event.url.pathname.startsWith('/__shippie/')) {
        if (!event.platform?.env) {
          return new Response('Platform bindings unavailable.', {
            status: 503,
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          });
        }
        const ctx: WrapperContext = {
          request: event.request,
          env: event.platform.env,
          slug: containerSlugForRequest(subdomain),
          traceId: firstPartyTraceId(event.request),
        };
        const res = await dispatchWrapperSystemRoute(ctx, event.url.pathname);
        return finalizeWrapperResponse(
          res ??
            Response.json(
              {
                error: 'not_found',
                message:
                  'This __shippie/* route is not yet implemented in the current build.',
              },
              { status: 404 },
            ),
          ctx,
        );
      }
      const targetPath = event.url.pathname === '/' ? '' : event.url.pathname;
      const search = new URLSearchParams(event.url.search);
      for (const [key, value] of Object.entries(showcaseTarget.searchParams ?? {})) {
        search.set(key, value);
      }
      const query = search.toString();
      const target =
        event.url.pathname === '/'
          ? `https://shippie.app/${showcaseSlug}${query ? `?${query}` : ''}`
          : `https://shippie.app/${showcaseSlug}${targetPath}${query ? `?${query}` : ''}`;
      return new Response(null, {
        status: 302,
        headers: { location: target, 'cache-control': 'public, max-age=60' },
      });
    }

    if (!event.platform?.env) {
      return new Response('Platform bindings unavailable.', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' }
      });
    }
    const res = await dispatchMakerSubdomain({
      request: event.request,
      env: event.platform.env,
      waitUntil: event.platform.ctx?.waitUntil?.bind(event.platform.ctx)
    });
    if (res) return res;
    // Fell through — let SvelteKit handle (rare; only for hosts that
    // resolveHostFull returns null for). Should be a 404 page.
  }

  const platformWrapperResponse = await platformWrapperSystemRoute(event);
  if (platformWrapperResponse) return platformWrapperResponse;

  const runtimeAssetResponse = await runtimeAssetTarget(event);
  if (runtimeAssetResponse) return runtimeAssetResponse;

  // Platform host — wire Lucia.
  event.locals.user = null;
  event.locals.session = null;
  event.locals.lucia = null;

  if (event.platform?.env.DB) {
    const lucia = createLucia(event.platform.env.DB, event.platform.env);
    event.locals.lucia = lucia;

    const sessionId = event.cookies.get(lucia.sessionCookieName) ?? null;
    if (sessionId) {
      try {
        const { session, user } = await lucia.validateSession(sessionId);
        if (session && session.fresh) {
          const cookie = lucia.createSessionCookie(session.id);
          event.cookies.set(cookie.name, cookie.value, {
            path: '.',
            ...cookie.attributes
          });
        }
        if (!session) {
          const blank = lucia.createBlankSessionCookie();
          event.cookies.set(blank.name, blank.value, {
            path: '.',
            ...blank.attributes
          });
        }
        if (user) {
          // Populate locals.user with our app shape (id from row PK + attrs).
          event.locals.user = {
            id: user.id,
            email: user.email,
            username: user.username,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            isAdmin: user.isAdmin,
            isAnonymous: user.isAnonymous,
            recoveryAccountId: user.recoveryAccountId,
            adminDeviceVersion: user.adminDeviceVersion,
          };
          // Mark the operator's browser so their OWN traffic is excluded from
          // analytics everywhere — the apex Dock and every *.shippie.app maker
          // subdomain. The marker is domain-scoped to .shippie.app so it rides
          // cross-subdomain to the /__shippie/* ingest endpoints (which run
          // before session validation and have no user context). Mint once,
          // when absent; it self-expires and re-mints on the next authed load.
          const ownerSecret = event.platform?.env.AUTH_SECRET;
          const secure = event.url.protocol === 'https:';
          if (user.isAdmin && ownerSecret && !event.cookies.get(ownerCookieName(secure))) {
            try {
              const value = await signOwnerMarker(user.id, ownerSecret);
              event.cookies.set(ownerCookieName(secure), value, {
                path: '/',
                httpOnly: true,
                sameSite: 'lax',
                secure,
                maxAge: OWNER_TTL_SECONDS,
                ...(secure ? { domain: '.shippie.app' } : {}),
              });
            } catch (err) {
              console.error('[analytics] owner marker mint failed', err);
            }
          }
        }
        event.locals.session = session;
        if (session && event.platform?.env.DB) {
          void touchSessionContext({
            db: event.platform.env.DB,
            sessionId: session.id,
            request: event.request,
          }).catch((err) => {
            console.error('[auth] touchSessionContext failed', err);
          });
        }
      } catch (err) {
        // A THROWN error here is a transient failure (e.g. a D1 read/write blip
        // during validateSession — the Lucia adapter even writes on validate),
        // NOT proof the session is invalid. Do NOT blank the cookie: that would
        // log a valid user out on a single flaky DB call (the "keep getting
        // logged out on the same browser" bug). Stay anonymous for this one
        // request and leave the cookie so the next request re-validates. A
        // genuinely-invalid session is the `!session` branch above, which is
        // the only place we clear the cookie.
        console.error('[auth] session validation errored; continuing anonymous (cookie kept)', err);
      }
    }
  }

  // Security headers for the authed platform UI (Dock / You / admin / app
  // detail). This origin holds the Lucia session cookie, so it must not be
  // framable cross-site (clickjacking) and must not MIME-sniff. We deliberately
  // do NOT set a full content CSP here — SvelteKit's inline hydration needs
  // hash/nonce handling that's configured separately — but frame/sniff/referrer
  // headers are safe and close the highest-value gap. Maker-app subdomains,
  // drops, and runtime assets return earlier with their own (stricter) CSP.
  const response = await resolve(event);
  // A WebSocket upgrade (101 Switching Protocols — e.g. the SignalRoom relay at
  // /__shippie/signal/<roomId>) carries IMMUTABLE headers in workerd, and is not
  // a framable HTML surface. Mutating it throws "Can't modify immutable headers"
  // and 500s the upgrade, silently breaking all cross-device relay sync. Skip the
  // UI security-header pass entirely for it.
  if (response.status === 101) return response;
  if (!response.headers.has('x-frame-options')) {
    response.headers.set('x-frame-options', 'SAMEORIGIN');
  }
  if (!response.headers.has('x-content-type-options')) {
    response.headers.set('x-content-type-options', 'nosniff');
  }
  if (!response.headers.has('referrer-policy')) {
    response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  }
  // Content-CSP in REPORT-ONLY mode on apex HTML: observe what a strict enforced
  // policy would block (reported to the existing /api/csp-report sink) WITHOUT
  // breaking the UI. The safe first step toward enforcement — SvelteKit's inline
  // hydration will report under `script-src 'self'`, signalling the hash/nonce
  // work needed before this can be promoted to an enforcing CSP.
  const contentType = response.headers.get('content-type') ?? '';
  if (
    contentType.includes('text/html') &&
    !response.headers.has('content-security-policy') &&
    !response.headers.has('content-security-policy-report-only')
  ) {
    response.headers.set(
      'content-security-policy-report-only',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; " +
        "frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; " +
        'report-uri /api/csp-report',
    );
  }
  return response;
};

function firstPartyTraceId(request: Request): string {
  const incoming = request.headers.get('x-shippie-trace-id');
  if (incoming && /^[a-zA-Z0-9-]{1,64}$/.test(incoming)) return incoming;
  return crypto.randomUUID();
}

async function platformWrapperSystemRoute(event: Parameters<Handle>[0]['event']): Promise<Response | null> {
  if (!PLATFORM_HOSTS.has(event.url.hostname)) return null;
  if (!isApexWrapperSystemPath(event.url.pathname)) return null;
  if (!event.platform?.env) {
    return new Response('Platform bindings unavailable.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  const slug = inferFirstPartyRuntimeSlug(event) ?? 'shippie';
  const ctx: WrapperContext = {
    request: event.request,
    env: event.platform.env,
    slug,
    traceId: firstPartyTraceId(event.request),
  };
  const res = await dispatchWrapperSystemRoute(ctx, event.url.pathname);
  return res ? finalizeWrapperResponse(res, ctx) : null;
}

function isApexWrapperSystemPath(pathname: string): boolean {
  return (
    pathname === '/__shippie/local.js' ||
    pathname.startsWith('/__shippie/local/') ||
    pathname === '/__shippie/meta' ||
    pathname === '/__shippie/manifest' ||
    pathname === '/__shippie/manifest.json' ||
    pathname === '/__shippie/sw.js' ||
    pathname === '/__shippie/assets.json' ||
    pathname === '/__shippie/sdk.js' ||
    pathname === '/__shippie/install' ||
    pathname === '/__shippie/install/phone' ||
    pathname === '/__shippie/feedback' ||
    /^\/__shippie\/feedback\/[^/]+\/vote$/.test(pathname) ||
    pathname === '/__shippie/analytics' ||
    pathname === '/__shippie/beacon' ||
    pathname === '/__shippie/handoff' ||
    pathname === '/__shippie/push/vapid-key' ||
    pathname === '/__shippie/push/subscribe' ||
    pathname === '/__shippie/push/unsubscribe' ||
    pathname === '/__shippie/data' ||
    pathname === '/__shippie/connections' ||
    pathname === '/__shippie/connections.json' ||
    pathname === '/__shippie/group' ||
    pathname === '/__shippie/group/' ||
    /^\/__shippie\/group\/[^/]+\/moderate$/.test(pathname) ||
    /^\/__shippie\/icons\/[^/]+$/.test(pathname) ||
    /^\/__shippie\/splash\/[^/]+$/.test(pathname)
  );
}

function inferFirstPartyRuntimeSlug(event: Parameters<Handle>[0]['event']): string | null {
  const direct =
    event.url.searchParams.get('slug') ??
    event.url.searchParams.get('app') ??
    event.url.searchParams.get('appSlug');
  const directSlug = direct ? canonicalFirstPartySlug(direct) : null;
  if (directSlug) return directSlug;

  const referer = event.request.headers.get('referer') ?? event.request.headers.get('referrer');
  if (!referer) return null;
  try {
    const url = new URL(referer);
    const runtimeMatch = /^\/__shippie-run\/([^/]+)(?:\/|$)/.exec(url.pathname);
    const runMatch = /^\/run\/([^/]+)(?:\/|$)/.exec(url.pathname);
    const slug = runtimeMatch?.[1] ?? runMatch?.[1] ?? null;
    return slug ? canonicalFirstPartySlug(slug) : null;
  } catch {
    return null;
  }
}

function canonicalFirstPartySlug(slug: string): string | null {
  let decoded = '';
  try {
    decoded = decodeURIComponent(slug).trim();
  } catch {
    return null;
  }
  if (!decoded) return null;
  if (decoded === SHELL_APP_SLUG) return decoded;
  if (!isFirstPartyShowcase(decoded)) return null;
  return containerSlugForRequest(decoded);
}

async function runtimeAssetTarget(event: Parameters<Handle>[0]['event']): Promise<Response | null> {
  if (event.request.method !== 'GET' && event.request.method !== 'HEAD') return null;
  const match = /^\/__shippie-run\/([^/]+)(?:\/(.*))?$/.exec(event.url.pathname);
  if (!match) return null;
  const slug = match[1]!;
  if (LOCAL_PLATFORM_HOSTS.has(event.url.hostname)) {
    const localAssetPath = match[2] ?? '';
    if (localAssetPath.includes('.')) return null;
    const fallbackUrl = new URL(event.url);
    fallbackUrl.pathname = `/__shippie-run/${slug}/index.html`;
    return event.fetch(fallbackUrl);
  }
  const assetPath = match[2] ?? '';

  const assets = event.platform?.env.ASSETS;
  if (!assets) return null;

  const response = await assets.fetch(event.url);
  if (response.status === 404 && !assetPath.includes('.')) {
    const fallbackUrl = new URL(event.url);
    fallbackUrl.pathname = `/__shippie-run/${slug}/index.html`;
    return withShippieRuntimeCsp(withArcadeCspIfArcade(slug, await assets.fetch(fallbackUrl)));
  }
  return withShippieRuntimeCsp(withArcadeCspIfArcade(slug, response));
}

/**
 * Wrap an `assets.fetch()` response with the arcade CSP header when
 * the slug is a first-party arcade showcase. Preserves status, all
 * existing headers (incl. cache-control / etag / content-type /
 * content-encoding), and the body stream — never re-encodes or
 * buffers. Defence-in-depth alongside the bake-time `<meta>` tag.
 *
 * Non-arcade slugs return the original response unchanged.
 */
function withArcadeCspIfArcade(slug: string, response: Response): Response {
  const entry = curationFor(slug);
  if (entry?.surface !== 'arcade') return response;
  // Don't inject on error responses — those are usually 404 HTML the
  // SvelteKit error template renders, and a stale CSP would attach
  // to the wrong origin context.
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  // If a CSP is already present (defence-in-depth from the meta tag
  // can't set this header; only this code path does), don't double-set.
  if (!headers.has('content-security-policy')) {
    headers.set('content-security-policy', buildArcadeCsp());
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Launch-safety net: no `/api/*` route may ever surface an HTTP 500 to a user.
 *
 * Showcase backends (Cannon's social feeds, ratings, leaderboards, wayfarer
 * guides, …) read from D1/KV, and a transient backend hiccup in an un-guarded
 * handler propagates as an unhandled 500 — intermittent, "some users only",
 * and exactly the failure Cannon was hitting. This wrapper catches both a
 * thrown error and a 500 *response* produced by SvelteKit's internal endpoint
 * error handling, and degrades any API request to a safe 503 the client treats
 * as "couldn't refresh — keep last-good cache / bundled seed". The real error
 * is logged so the underlying cause is still findable. Non-API (page) requests
 * are passed through untouched so the normal error page still renders.
 */
function apiUnavailable(): Response {
  return new Response(JSON.stringify({ error: 'unavailable' }), {
    status: 503,
    headers: {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

export const handle: Handle = async (input) => {
  const isApi = input.event.url.pathname.startsWith('/api/');
  if (!isApi) return baseHandle(input);
  try {
    const response = await baseHandle(input);
    if (response.status === 500) {
      console.error('[api-net] intercepted 500 → 503', input.event.url.pathname);
      return apiUnavailable();
    }
    return response;
  } catch (err) {
    console.error('[api-net] handler threw → 503', input.event.url.pathname, err);
    return apiUnavailable();
  }
};
