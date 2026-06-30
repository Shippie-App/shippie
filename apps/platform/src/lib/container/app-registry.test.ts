import { describe, expect, test } from 'vitest';
import { findRequestedApp, manifestToContainerApp, pickBaseApps, visibleContainerApps } from './app-registry';
import { curatedApps } from './state';
import { SHIPPIE_PACKAGE_SCHEMA, type AppPackageManifest } from '@shippie/app-package-contract';

describe('findRequestedApp', () => {
  test('resolves public runtime aliases to curated container slugs', () => {
    const app = findRequestedApp(curatedApps, 'recipe');
    expect(app?.slug).toBe('palate');
    expect(app?.standaloneUrl).toBe('/run/palate');
  });

  test('resolves legacy recipe-saver requests to the consolidated food app', () => {
    const app = findRequestedApp(curatedApps, 'recipe-saver');
    expect(app?.slug).toBe('palate');
  });

  test('keeps retired slugs resolvable through their consolidated homes', () => {
    expect(findRequestedApp(curatedApps, 'live-room')?.slug).toBe('match-room');
    expect(findRequestedApp(curatedApps, 'habit-tracker')?.slug).toBe('chiwit');
    expect(findRequestedApp(curatedApps, 'body-metrics')?.slug).toBe('lift');
  });

  test('resolves standalone mini-game requests into Arcade', () => {
    const app = findRequestedApp(curatedApps, 'snake');
    expect(app?.slug).toBe('arcade');
    expect(app?.standaloneUrl).toBe('/run/arcade');
  });
});

describe('visibleContainerApps', () => {
  test('hides archived apps from launcher surfaces without deleting them from the registry', () => {
    const visible = visibleContainerApps(curatedApps);
    const visibleSlugs = new Set(visible.map((app) => app.slug));
    const allSlugs = new Set(curatedApps.map((app) => app.slug));

    expect(allSlugs.has('habit-tracker')).toBe(true);
    expect(allSlugs.has('live-room')).toBe(true);
    expect(visibleSlugs.has('habit-tracker')).toBe(false);
    expect(visibleSlugs.has('live-room')).toBe(false);
    expect(allSlugs.has('sudoku')).toBe(false);
    expect(allSlugs.has('daily-puzzle')).toBe(false);
    expect(visibleSlugs.has('arcade')).toBe(true);
    expect(visibleSlugs.has('match-room')).toBe(true);
    expect(visibleSlugs.has('mevrouw')).toBe(false);
  });

  test('keeps imported apps visible when they do not declare a launch surface', () => {
    const [app] = visibleContainerApps([{ ...curatedApps[0], surface: undefined }]);
    expect(app?.id).toBe(curatedApps[0].id);
  });
});

describe('pickBaseApps', () => {
  test('keeps curated first-party apps when the package registry is partial', () => {
    const apps = pickBaseApps([
      packageSummary({ slug: 'palate', name: 'Packaged Palate' }),
    ]);
    const slugs = new Set(apps.map((app) => app.slug));

    expect(slugs.has('palate')).toBe(true);
    expect(slugs.has('habit-tracker')).toBe(false);
    expect(slugs.has('cycle')).toBe(true);
    expect(apps.find((app) => app.slug === 'palate')?.name).toBe('Packaged Palate');
  });

  test('appends compatible maker packages that are not in the curated catalogue', () => {
    const apps = pickBaseApps([
      packageSummary({ slug: 'maker-tool', name: 'Maker Tool' }),
    ]);

    expect(apps.at(-1)?.slug).toBe('maker-tool');
    expect(apps.find((app) => app.slug === 'palate')).toBeDefined();
  });
});

describe('manifestToContainerApp', () => {
  test('derives a runtime origin when portable packages do not bake one', () => {
    const app = manifestToContainerApp({
      schema: SHIPPIE_PACKAGE_SCHEMA,
      id: 'app_maker_tool',
      slug: 'maker-tool',
      name: 'Maker Tool',
      kind: 'local',
      entry: 'app/index.html',
      packageHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      createdAt: '2026-06-13T00:00:00.000Z',
      maker: { id: 'maker', name: 'Maker' },
      domains: {},
      runtime: { standalone: true, container: true, hub: true, minimumSdk: '1.0.0' },
    } satisfies AppPackageManifest);

    expect(app.standaloneUrl).toBe('https://maker-tool.shippie.app/');
  });
});

function packageSummary(input: { slug: string; name: string }) {
  return {
    id: `app_${input.slug.replaceAll('-', '_')}`,
    slug: input.slug,
    name: input.name,
    description: `${input.name} package`,
    appKind: 'local',
    entry: 'index.html',
    version: '1.0.0',
    packageHash: 'sha256:test',
    standaloneUrl: `https://${input.slug}.shippie.app`,
    visibility: 'public',
    owned: false,
    permissions: {
      schema: 'shippie.permissions.v1',
      capabilities: {},
    },
  } as Parameters<typeof pickBaseApps>[0][number];
}
