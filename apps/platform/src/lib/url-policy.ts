/**
 * URL policy for Shippie app surfaces.
 *
 * Public URLs are human/share surfaces. Runtime URLs are isolation surfaces.
 * Do not store either in portable package artifacts: derive them from the
 * current request origin so prod, canary, local dev, and self-hosted installs
 * keep the same artifact semantics.
 */

export function publicAppPath(slug: string, existingSearch = ''): string {
  const query = normalizeSearch(existingSearch);
  return `/${encodeURIComponent(slug)}${query}`;
}

export function publicAppUrl(origin: string, slug: string): string {
  try {
    return new URL(publicAppPath(slug), origin).toString();
  } catch {
    return `https://shippie.app/${encodeURIComponent(slug)}`;
  }
}

export function appDetailPath(slug: string, existingSearch = ''): string {
  const query = normalizeSearch(existingSearch);
  return `/apps/${encodeURIComponent(slug)}${query}`;
}

export function legacyRunPath(slug: string, existingSearch = ''): string {
  const query = normalizeSearch(existingSearch);
  return `/run/${encodeURIComponent(slug)}${query}`;
}

/**
 * Technical runtime origin for third-party maker apps. This is intentionally
 * not the public URL: the subdomain/custom-domain origin is the browser
 * isolation boundary for unsandboxed runtime iframes and maker PWAs.
 */
export function runtimeSubdomainUrl(origin: string, slug: string): string {
  try {
    const u = new URL(origin);
    const portSuffix = u.port ? `:${u.port}` : '';
    return `${u.protocol}//${slug}.${u.hostname}${portSuffix}/`;
  } catch {
    return `https://${slug}.shippie.app/`;
  }
}

export interface RuntimeDomainPolicy {
  canonical?: string;
  custom?: readonly string[];
}

export function runtimeUrlForApp(
  origin: string,
  slug: string,
  domains?: RuntimeDomainPolicy | null,
): string {
  const canonical = domains?.canonical;
  if (canonical && /^https?:\/\//i.test(canonical)) return ensureTrailingSlash(canonical);
  return runtimeSubdomainUrl(origin, slug);
}

export function domainList(domains?: RuntimeDomainPolicy | null): string[] {
  return [
    ...(domains?.canonical ? [domains.canonical] : []),
    ...(domains?.custom ?? []),
  ];
}

function normalizeSearch(existingSearch: string): string {
  if (!existingSearch) return '';
  return existingSearch.startsWith('?') ? existingSearch : `?${existingSearch}`;
}

function ensureTrailingSlash(url: string): string {
  try {
    const u = new URL(url);
    if (!u.pathname || u.pathname === '') u.pathname = '/';
    return u.toString();
  } catch {
    return url.endsWith('/') ? url : `${url}/`;
  }
}
