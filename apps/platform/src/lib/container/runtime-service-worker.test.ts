import { describe, expect, test } from 'vitest';
import {
  runtimeSlugFromRuntimeUrl,
  runtimeSlugFromServiceWorkerScope,
  shouldUnregisterRuntimeServiceWorker,
  unregisterRuntimeServiceWorkersForSlug,
  type RuntimeServiceWorkerRegistration,
} from './runtime-service-worker';

describe('runtime service worker scope helpers', () => {
  test('extracts first-party runtime slugs from iframe URLs', () => {
    expect(runtimeSlugFromRuntimeUrl('/__shippie-run/cannon/?shippie_embed=1', 'https://shippie.app')).toBe(
      'cannon',
    );
    expect(runtimeSlugFromRuntimeUrl('/run/cannon/', 'https://shippie.app')).toBe('cannon');
    expect(runtimeSlugFromRuntimeUrl('/__shippie-run/a%20b/', 'https://shippie.app')).toBe('a b');
  });

  test('rejects external runtime URLs when an origin is supplied', () => {
    expect(
      runtimeSlugFromRuntimeUrl('https://example.com/__shippie-run/cannon/', 'https://shippie.app'),
    ).toBeNull();
  });

  test('extracts only nested runtime service worker scopes', () => {
    expect(runtimeSlugFromServiceWorkerScope('https://shippie.app/__shippie-run/cannon/', 'https://shippie.app')).toBe(
      'cannon',
    );
    expect(runtimeSlugFromServiceWorkerScope('https://shippie.app/', 'https://shippie.app')).toBeNull();
    expect(runtimeSlugFromServiceWorkerScope('https://shippie.app/__shippie/', 'https://shippie.app')).toBeNull();
  });

  test('matches only the requested app slug on the current origin', () => {
    expect(
      shouldUnregisterRuntimeServiceWorker(
        'https://shippie.app/__shippie-run/cannon/',
        'cannon',
        'https://shippie.app',
      ),
    ).toBe(true);
    expect(
      shouldUnregisterRuntimeServiceWorker(
        'https://shippie.app/__shippie-run/wayfarer/',
        'cannon',
        'https://shippie.app',
      ),
    ).toBe(false);
    expect(
      shouldUnregisterRuntimeServiceWorker(
        'https://preview.shippie.app/__shippie-run/cannon/',
        'cannon',
        'https://shippie.app',
      ),
    ).toBe(false);
  });

  test('unregisters stale matching runtime workers without touching the root worker', async () => {
    const removed: string[] = [];
    const registrations: RuntimeServiceWorkerRegistration[] = [
      {
        scope: 'https://shippie.app/',
        unregister: async () => {
          removed.push('root');
          return true;
        },
      },
      {
        scope: 'https://shippie.app/__shippie-run/cannon/',
        unregister: async () => {
          removed.push('cannon');
          return true;
        },
      },
      {
        scope: 'https://shippie.app/__shippie-run/wayfarer/',
        unregister: async () => {
          removed.push('wayfarer');
          return true;
        },
      },
    ];

    const result = await unregisterRuntimeServiceWorkersForSlug('cannon', {
      origin: 'https://shippie.app',
      getRegistrations: async () => registrations,
    });

    expect(result).toEqual({ attempted: 1, removed: 1 });
    expect(removed).toEqual(['cannon']);
  });
});
