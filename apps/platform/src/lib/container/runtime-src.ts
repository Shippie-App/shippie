/**
 * Returns true when `url` is a first-party Shippie runtime surface that runs
 * same-origin inside the platform worker (`/__shippie-run/…` paths, relative
 * `/run/…` paths that the launcher rewrites, and localhost dev server URLs).
 *
 * These frames share the same origin as the container shell, so adding a
 * `sandbox` attribute would be ineffective (same-origin + scripts is a no-op)
 * and causes browser console warnings before hydration. Only external absolute
 * URLs returned as `false` here need the extra `sandbox` guard.
 *
 * Fail-closed: a malformed absolute URL is NOT treated as first-party —
 * the container applies sandbox to the unknown frame rather than silently
 * granting same-origin access.
 */
export function isFirstPartyRuntimeUrl(url: string): boolean {
  // Relative paths: /run/…, /__shippie-run/…, or any non-absolute path
  if (!url.startsWith('http://') && !url.startsWith('https://')) return true;
  // Localhost dev server URLs — treated as first-party during development
  try {
    const { hostname } = new URL(url);
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]'
    ) {
      return true;
    }
  } catch {
    // Malformed absolute URL — fail closed: sandbox the unknown frame rather
    // than treating it as same-origin.
    return false;
  }
  return false;
}

interface RuntimeApp {
  devUrl?: string | null;
  standaloneUrl?: string | null;
}

interface RuntimeSrcOptions {
  preferDevUrl?: boolean;
  searchParams?: URLSearchParams | string;
  path?: string | null;
}

/**
 * Pick the iframe URL for an app based on environment:
 * - Localhost uses the bundled /__shippie-run/<slug>/ app by default so the
 *   launcher works without also running every showcase dev server.
 * - Localhost can opt into the app dev server with preferDevUrl.
 * - Production prefers the internal same-origin runtime bundle when the
 *   public standalone URL is a /run/<slug>/ Shippie route.
 * - Absolute standalone URLs (custom domains / app subdomains) are still
 *   valid container runtimes and are paired with precise origin filtering.
 */
export function resolveRuntimeSrc(
  app: RuntimeApp,
  currentHostname: string,
  options: RuntimeSrcOptions = {},
): string | null {
  const onLocalhost =
    currentHostname === 'localhost' ||
    currentHostname === '127.0.0.1' ||
    currentHostname === '[::1]';
  if (onLocalhost && options.preferDevUrl && app.devUrl) return app.devUrl;
  if (app.standaloneUrl?.startsWith('/run/')) {
    return iframeRuntimeUrl(app.standaloneUrl, options.searchParams, options.path);
  }
  if (app.standaloneUrl && /^https?:\/\//i.test(app.standaloneUrl)) {
    return absoluteRuntimeUrl(app.standaloneUrl, options.searchParams, options.path);
  }
  return null;
}

function iframeRuntimeUrl(
  path: string,
  forwardedParams?: URLSearchParams | string,
  forwardedPath?: string | null,
): string {
  const [rawPath, rawQuery = ''] = path.split('?', 2);
  const runtimePath = appendRuntimePath(rawPath.replace(/^\/run\//, '/__shippie-run/'), forwardedPath);
  const normalizedPath = /^\/__shippie-run\/[^/]+$/.test(runtimePath)
    ? `${runtimePath}/`
    : runtimePath;
  return withRuntimeParams(normalizedPath, rawQuery, forwardedParams);
}

function absoluteRuntimeUrl(
  url: string,
  forwardedParams?: URLSearchParams | string,
  forwardedPath?: string | null,
): string {
  try {
    const u = new URL(url);
    const basePath = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
    u.pathname = appendRuntimePath(basePath || '/', forwardedPath);
    const merged = withRuntimeParams(u.pathname, u.search, forwardedParams);
    const [path, rawQuery = ''] = merged.split('?', 2);
    u.pathname = path;
    u.search = rawQuery ? `?${rawQuery}` : '';
    return u.toString();
  } catch {
    return url;
  }
}

function withRuntimeParams(
  path: string,
  rawQuery: string,
  forwardedParams?: URLSearchParams | string,
): string {
  const params = new URLSearchParams(rawQuery);
  if (forwardedParams) {
    const forwarded = typeof forwardedParams === 'string' ? new URLSearchParams(forwardedParams) : forwardedParams;
    forwarded.forEach((value, key) => {
      if (key === 'shippie_embed') return;
      params.set(key, value);
    });
  }
  params.set('shippie_embed', '1');
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function appendRuntimePath(basePath: string, forwardedPath?: string | null): string {
  if (!forwardedPath || forwardedPath === '/') return basePath;
  const suffix = forwardedPath.startsWith('/') ? forwardedPath : `/${forwardedPath}`;
  return `${basePath.replace(/\/+$/, '')}${suffix}`;
}
