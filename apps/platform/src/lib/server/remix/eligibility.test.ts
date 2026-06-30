import { describe, expect, test, vi } from 'vitest';

// These exercise the underlying remix-eligibility logic for the state in which
// the feature is enabled. Remix is OFF by default in the product (see
// $server/flags); the disabled-state behaviour is covered in remix-disabled.test.ts.
vi.mock('$server/flags', () => ({ REMIX_ENABLED: true }));

import { remixEligibilityForSlug } from './eligibility';

function dbReturning(row: Record<string, unknown> | undefined) {
  return {
    select() {
      return {
        from() {
          return this;
        },
        leftJoin() {
          return this;
        },
        where() {
          return this;
        },
        limit() {
          return Promise.resolve(row ? [row] : []);
        },
      };
    },
  } as never;
}

describe('remixEligibilityForSlug', () => {
  test('allows first-party showcases from the central open-source repo', async () => {
    await expect(
      remixEligibilityForSlug(dbReturning({
        id: 'app-coffee',
        slug: 'coffee',
        name: 'Coffee',
        tagline: 'Brew better.',
        visibilityScope: 'public',
        isArchived: false,
        githubRepo: null,
        sourceRepo: null,
        license: null,
        remixAllowed: false,
      }), 'coffee'),
    ).resolves.toEqual({
      ok: true,
      app: {
        id: 'app-coffee',
        slug: 'coffee',
        name: 'Coffee',
        tagline: 'Brew better.',
        templateId: 'showcase:coffee',
        sourceRepo: 'https://github.com/shippie-app/shippie/tree/main/apps/showcase-coffee',
        license: 'AGPL-3.0-or-later',
        latestVersion: null,
        dataFamily: null,
      },
    });
  });

  test('first-party showcases stay remixable even if the maker row sets remixAllowed: true with empty source/license', async () => {
    // Regression: prior behaviour required `!row.remixAllowed` to enter the
    // first-party fallback. If a maker row had `remixAllowed: true` but no
    // `sourceRepo` / `license` (the legitimate state for first-party
    // showcases — source lives in the monorepo, not the maker's profile),
    // the helper 400'd. First-party defaults should win unconditionally.
    await expect(
      remixEligibilityForSlug(dbReturning({
        id: 'app-coffee',
        slug: 'coffee',
        name: 'Coffee',
        tagline: 'Brew better.',
        visibilityScope: 'public',
        isArchived: false,
        githubRepo: null,
        sourceRepo: null,
        license: null,
        remixAllowed: true,
      }), 'coffee'),
    ).resolves.toEqual({
      ok: true,
      app: {
        id: 'app-coffee',
        slug: 'coffee',
        name: 'Coffee',
        tagline: 'Brew better.',
        templateId: 'showcase:coffee',
        sourceRepo: 'https://github.com/shippie-app/shippie/tree/main/apps/showcase-coffee',
        license: 'AGPL-3.0-or-later',
        latestVersion: null,
        dataFamily: null,
      },
    });
  });

  test('does not expose archived first-party showcases for remix', async () => {
    await expect(
      remixEligibilityForSlug(dbReturning({
        id: 'app-habit-tracker',
        slug: 'habit-tracker',
        name: 'Cadence',
        tagline: null,
        visibilityScope: 'public',
        isArchived: false,
        githubRepo: null,
        sourceRepo: null,
        license: null,
        remixAllowed: false,
      }), 'habit-tracker'),
    ).resolves.toEqual({
      ok: false,
      reason: 'The maker has not published source, license, and remix terms.',
    });
  });

  test('allows current first-party catalog apps without a D1 app row', async () => {
    // 'snake' canonicalises to the Arcade cabinet since the games consolidation.
    await expect(remixEligibilityForSlug(dbReturning(undefined), 'snake')).resolves.toEqual({
      ok: true,
      app: {
        id: null,
        slug: 'arcade',
        name: 'Arcade',
        tagline: null,
        templateId: 'showcase:arcade',
        sourceRepo: 'https://github.com/shippie-app/shippie/tree/main/apps/showcase-arcade',
        license: 'AGPL-3.0-or-later',
        latestVersion: null,
        dataFamily: null,
      },
    });
  });

  test('does not expose archived catalog-only apps', async () => {
    await expect(remixEligibilityForSlug(dbReturning(undefined), 'habit-tracker')).resolves.toEqual({
      ok: false,
      reason: 'This app is not publicly remixable.',
    });
  });

  test('rejects maker apps with unsafe source repo URLs', async () => {
    await expect(
      remixEligibilityForSlug(dbReturning({
        id: 'app-bad-source',
        slug: 'bad-source',
        name: 'Bad Source',
        tagline: null,
        visibilityScope: 'public',
        isArchived: false,
        githubRepo: null,
        sourceRepo: 'javascript:alert(1)',
        license: 'MIT',
        remixAllowed: true,
      }), 'bad-source'),
    ).resolves.toEqual({
      ok: false,
      reason: 'The maker has not published source, license, and remix terms.',
    });
  });
});
