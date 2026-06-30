import { describe, expect, test } from 'vitest';
import { load } from './+page.server';

function callLoad({ slug, path, search = '' }: { slug: string; path: string; search?: string }): unknown {
  const event = {
    platform: undefined,
    params: { slug, path },
    url: new URL(`https://shippie.app/run/${slug}/${path}${search}`),
  };
  return (load as unknown as (e: typeof event) => unknown)(event);
}

describe('/run/[slug]/[...path] legacy redirects', () => {
  test('canonical slug redirects to clean public deep path', async () => {
    try {
      await callLoad({ slug: 'palate', path: 'recipes/42', search: '?print=1' });
      throw new Error('expected redirect');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate/recipes/42?print=1');
    }
  });

  test('encodes clean public deep path redirects', async () => {
    try {
      await callLoad({ slug: 'palate', path: 'recipes/quick prep', search: '?print=1' });
      throw new Error('expected redirect');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate/recipes/quick%20prep?print=1');
    }
  });

  test('first-party alias redirects to clean successor deep path with injected params', async () => {
    try {
      await callLoad({ slug: 'shopping-list', path: 'items', search: '?invite=abc' });
      throw new Error('expected redirect');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate/items?invite=abc&tab=shop&from=shopping-list');
    }
  });
});
