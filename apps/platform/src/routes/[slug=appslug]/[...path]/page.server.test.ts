import { describe, expect, test } from 'vitest';
import { load } from './+page.server';

function callLoad({ slug, path, search = '' }: { slug: string; path: string; search?: string }): unknown {
  const event = {
    platform: undefined,
    params: { slug, path },
    url: new URL(`https://shippie.app/${slug}/${path}${search}`),
    request: new Request(`https://shippie.app/${slug}/${path}${search}`),
    setHeaders: () => undefined,
    depends: () => undefined,
  };
  return (load as unknown as (e: typeof event) => unknown)(event);
}

describe('/[slug=appslug]/[...path]/+page.server load', () => {
  test('old first-party aliases redirect to canonical clean deep URL', async () => {
    try {
      await callLoad({ slug: 'shopping-list', path: 'items', search: '?invite=abc' });
      throw new Error('expected redirect');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate/items?invite=abc&tab=shop&from=shopping-list');
    }
  });

  test('encodes canonical redirect deep path segments', async () => {
    try {
      await callLoad({ slug: 'shopping-list', path: 'recipes/quick prep', search: '?invite=abc' });
      throw new Error('expected redirect');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate/recipes/quick%20prep?invite=abc&tab=shop&from=shopping-list');
    }
  });

  test('unknown clean deep URL 404s when DB bindings are unavailable', async () => {
    try {
      await callLoad({ slug: 'not-a-real-app', path: 'anything' });
      throw new Error('expected 404');
    } catch (err) {
      const r = err as { status?: number };
      expect(r.status).toBe(404);
    }
  });
});
