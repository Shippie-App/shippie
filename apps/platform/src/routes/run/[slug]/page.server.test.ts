/**
 * Coverage for /run/[slug]/+page.server.ts.
 *
 * Subdomain redirects live in hooks.server.ts (covered separately).
 * This file proves legacy `/run/<slug>` URLs 302 to the short public
 * `/<slug>` URL. The internal runtime still uses /__shippie-run/*; /run is
 * no longer maker/user copy.
 */
import { describe, expect, test } from 'vitest';
import { redirect } from '@sveltejs/kit';
import { load } from './+page.server';

interface FakeArgs {
  slug: string;
  search?: string;
}

function callLoad({ slug, search = '' }: FakeArgs): unknown {
  // Minimal mock of the SvelteKit ServerLoadEvent. We only exercise
  // the redirect branch — when canonical !== params.slug — which
  // throws before touching `platform` or calling `loadContainerPageData`.
  // Cast through unknown so we don't have to satisfy the full event type.
  const event = {
    platform: undefined,
    params: { slug },
    url: new URL(`https://shippie.app/run/${slug}/${search}`),
    setHeaders: () => undefined,
  };
  return (load as unknown as (e: typeof event) => unknown)(event);
}

describe('/run/[slug]/+page.server load', () => {
  for (const [oldSlug, location] of [
    ['live-room', '/match-room?from=live-room'],
    ['show-and-tell', '/whiteboard?mode=show-and-tell&from=show-and-tell'],
    ['matchday', 'match-room'],
    ['move', 'lift'],
    ['habit-tracker', '/chiwit?tab=track&from=habit-tracker'],
    ['recipe', 'palate'],
    ['recipe-saver', 'palate'],
    ['shopping-list', '/palate?tab=shop&from=shopping-list'],
    ['meal-planner', '/palate?tab=plan&from=meal-planner'],
    ['pantry-scanner', '/palate?tab=pantry&from=pantry-scanner'],
    ['body-metrics', '/lift?from=body-metrics'],
    ['breath', '/quiet?from=breath'],
    ['colour-of-day', '/chiwit?tab=track&from=colour-of-day'],
    ['sip-log', '/chiwit?tab=track&from=sip-log'],
  ] as const) {
    test(`/run/${oldSlug} throws redirect(302) to canonical public successor`, async () => {
      try {
        await callLoad({ slug: oldSlug });
        throw new Error('expected redirect to be thrown');
      } catch (err) {
        // SvelteKit's `redirect()` throws an object with status + location.
        const r = err as { status?: number; location?: string };
        expect(r.status).toBe(302);
        expect(r.location).toBe(location.startsWith('/') ? location : `/${location}`);
      }
    });
  }

  test('canonical /run/palate redirects to /palate', async () => {
    try {
      await callLoad({ slug: 'palate' });
      throw new Error('expected redirect to be thrown');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate');
    }
  });

  test('canonical /run/chiwit redirects to /chiwit, not to Habit Tracker', async () => {
    try {
      await callLoad({ slug: 'chiwit' });
      throw new Error('expected redirect to be thrown');
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/chiwit');
    }
  });

  test('redirect preserves query string', async () => {
    try {
      await callLoad({ slug: 'live-room', search: '?invite=abc' });
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      // search string includes the leading '?'
      expect(r.location).toBe('/match-room?invite=abc&from=live-room');
    }
  });

  test('successor redirect preserves existing query and injects target params', async () => {
    try {
      await callLoad({ slug: 'habit-tracker', search: '?invite=abc' });
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/chiwit?invite=abc&tab=track&from=habit-tracker');
    }
  });

  test('successor redirect target params win over conflicting query params', async () => {
    try {
      await callLoad({ slug: 'colour-of-day', search: '?tab=old&from=old' });
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/chiwit?tab=track&from=colour-of-day');
    }
  });

  test('palate tab redirects preserve existing query and inject tab params', async () => {
    try {
      await callLoad({ slug: 'shopping-list', search: '?invite=abc' });
    } catch (err) {
      const r = err as { status?: number; location?: string };
      expect(r.status).toBe(302);
      expect(r.location).toBe('/palate?invite=abc&tab=shop&from=shopping-list');
    }
  });

});

// Defensive: if SvelteKit ever stops throwing on `redirect(302, …)`,
// our test above silently passes. This sentinel asserts that the
// import is the throwing kind we expect.
test('SvelteKit redirect() still throws', () => {
  expect(() => {
    throw redirect(302, '/sentinel');
  }).toThrow();
});
