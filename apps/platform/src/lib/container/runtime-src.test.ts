import { describe, expect, test } from 'vitest';
import { resolveRuntimeSrc, isFirstPartyRuntimeUrl } from './runtime-src';

describe('resolveRuntimeSrc', () => {
  test('uses bundled internal runtime app on localhost by default', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: 'http://localhost:5192', standaloneUrl: '/run/recipe/' },
        'localhost',
      ),
    ).toBe('/__shippie-run/recipe/?shippie_embed=1');
  });

  test('uses devUrl on localhost when explicitly requested', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: 'http://localhost:5192', standaloneUrl: '/run/recipe/' },
        'localhost',
        { preferDevUrl: true },
      ),
    ).toBe('http://localhost:5192');
  });

  test('uses iframe-safe same-origin runtime path in production', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: 'http://localhost:5192', standaloneUrl: '/run/recipe/' },
        'shippie.app',
      ),
    ).toBe('/__shippie-run/recipe/?shippie_embed=1');
  });

  test('normalizes extensionless /run paths before adding embed marker', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: null, standaloneUrl: '/run/recipe' },
        'shippie.app',
      ),
    ).toBe('/__shippie-run/recipe/?shippie_embed=1');
  });

  test('forwards focused route query params into the iframe runtime', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: null, standaloneUrl: '/run/crewtrip/' },
        'shippie.app',
        { searchParams: new URLSearchParams('event=OLIVE-GROVE-10&role=crew&shippie_embed=0') },
      ),
    ).toBe('/__shippie-run/crewtrip/?event=OLIVE-GROVE-10&role=crew&shippie_embed=1');
  });

  test('forwards clean public subpaths into the same-origin runtime path', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: null, standaloneUrl: '/run/crewtrip/' },
        'shippie.app',
        { path: '/events/olive-grove', searchParams: 'role=crew' },
      ),
    ).toBe('/__shippie-run/crewtrip/events/olive-grove?role=crew&shippie_embed=1');
  });

  test('allows absolute standalone URLs for custom domains and subdomains', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: null, standaloneUrl: 'https://recipes.example.com/' },
        'shippie.app',
      ),
    ).toBe('https://recipes.example.com/?shippie_embed=1');
  });

  test('forwards clean public subpaths into absolute runtime origins', () => {
    expect(
      resolveRuntimeSrc(
        { devUrl: null, standaloneUrl: 'https://recipes.example.com/' },
        'shippie.app',
        { path: '/recipes/42', searchParams: 'print=1' },
      ),
    ).toBe('https://recipes.example.com/recipes/42?print=1&shippie_embed=1');
  });

  test('returns null when no iframe-safe runtime is known', () => {
    expect(resolveRuntimeSrc({ devUrl: null, standaloneUrl: null }, 'shippie.app')).toBeNull();
  });
});

describe('isFirstPartyRuntimeUrl — sandbox predicate', () => {
  test('same-origin /__shippie-run/ path is first-party', () => {
    expect(isFirstPartyRuntimeUrl('/__shippie-run/recipe/?shippie_embed=1')).toBe(true);
  });

  test('same-origin /run/ path is first-party', () => {
    expect(isFirstPartyRuntimeUrl('/run/recipe/')).toBe(true);
  });

  test('relative path without leading slash is first-party', () => {
    expect(isFirstPartyRuntimeUrl('run/recipe/')).toBe(true);
  });

  test('localhost absolute URL is first-party (dev server)', () => {
    expect(isFirstPartyRuntimeUrl('http://localhost:5192/')).toBe(true);
  });

  test('127.0.0.1 absolute URL is first-party', () => {
    expect(isFirstPartyRuntimeUrl('http://127.0.0.1:5192/')).toBe(true);
  });

  test('external https absolute URL is NOT first-party', () => {
    expect(isFirstPartyRuntimeUrl('https://recipes.example.com/?shippie_embed=1')).toBe(false);
  });

  test('external custom subdomain is NOT first-party', () => {
    expect(isFirstPartyRuntimeUrl('https://cannon.shippie.app/?shippie_embed=1')).toBe(false);
  });

  test('external https URL with path is NOT first-party', () => {
    expect(isFirstPartyRuntimeUrl('https://recipes.example.com/recipes/42?print=1&shippie_embed=1')).toBe(false);
  });

  test('(c) malformed absolute URL is NOT first-party — fail closed', () => {
    // A malformed absolute URL that starts with http:// but fails URL parsing
    // must be sandboxed (fail closed) rather than trusted as first-party.
    expect(isFirstPartyRuntimeUrl('http://[invalid')).toBe(false);
  });
});
