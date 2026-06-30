export type RuntimeServiceWorkerRegistration = Pick<ServiceWorkerRegistration, 'scope' | 'unregister'>;

export interface RuntimeServiceWorkerCleanupResult {
  attempted: number;
  removed: number;
}

interface RuntimeServiceWorkerCleanupDeps {
  getRegistrations?: () => Promise<readonly RuntimeServiceWorkerRegistration[]>;
  origin?: string | null;
}

const FALLBACK_ORIGIN = 'https://shippie.app';

export function runtimeSlugFromRuntimeUrl(src: string, origin?: string | null): string | null {
  const url = parseUrl(src, origin);
  if (!url || !sameOrigin(url, origin)) return null;
  const match = /^\/(?:__shippie-run|run)\/([^/]+)(?:\/|$)/.exec(url.pathname);
  return match ? safeDecode(match[1]!) : null;
}

export function runtimeSlugFromServiceWorkerScope(scope: string, origin?: string | null): string | null {
  const url = parseUrl(scope, origin);
  if (!url || !sameOrigin(url, origin)) return null;
  const match = /^\/__shippie-run\/([^/]+)(?:\/|$)/.exec(url.pathname);
  return match ? safeDecode(match[1]!) : null;
}

export function shouldUnregisterRuntimeServiceWorker(
  scope: string,
  slug: string,
  origin?: string | null,
): boolean {
  return runtimeSlugFromServiceWorkerScope(scope, origin) === slug;
}

export async function unregisterRuntimeServiceWorkersForSlug(
  slug: string,
  deps: RuntimeServiceWorkerCleanupDeps = {},
): Promise<RuntimeServiceWorkerCleanupResult> {
  const getRegistrations = deps.getRegistrations ?? currentRegistrationGetter();
  if (!slug || !getRegistrations) return { attempted: 0, removed: 0 };

  let attempted = 0;
  let removed = 0;
  const origin = deps.origin ?? currentOrigin();
  const registrations = await getRegistrations();
  await Promise.all(
    registrations.map(async (registration) => {
      if (!shouldUnregisterRuntimeServiceWorker(registration.scope, slug, origin)) return;
      attempted += 1;
      try {
        if (await registration.unregister()) removed += 1;
      } catch {
        /* best-effort stale worker cleanup */
      }
    }),
  );
  return { attempted, removed };
}

function currentRegistrationGetter(): (() => Promise<readonly RuntimeServiceWorkerRegistration[]>) | null {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.getRegistrations) return null;
  return () => navigator.serviceWorker.getRegistrations();
}

function currentOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  return window.location.origin;
}

function parseUrl(value: string, origin?: string | null): URL | null {
  try {
    return new URL(value, `${origin ?? FALLBACK_ORIGIN}/`);
  } catch {
    return null;
  }
}

function sameOrigin(url: URL, origin?: string | null): boolean {
  if (!origin) return true;
  try {
    return url.origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
