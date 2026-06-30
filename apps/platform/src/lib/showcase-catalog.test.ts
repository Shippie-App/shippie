import { describe, expect, test } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIRST_PARTY_CURATION } from '$lib/_generated/first-party-curation';
import { SHOWCASE_PRECACHE, SHOWCASE_SLUGS } from '$lib/_generated/showcase-catalog';
import {
  ARCADE_CSP_INJECTION_MARKER,
  CONTAINER_LOCAL_DB_BRIDGE_SCRIPT,
  CONTAINER_LOCAL_DB_BRIDGE_SCRIPT_HASH,
} from '$lib/curation/arcade-csp';
import { ARCADE_GAME_SLUGS, FIRST_PARTY_SHOWCASE_SLUGS } from '$lib/showcase-slugs';
import { curatedApps } from '$lib/container/state';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const APPS_DIR = join(REPO_ROOT, 'apps');
const STATIC_RUNTIME_DIR = join(REPO_ROOT, 'apps', 'platform', 'static', '__shippie-run');

describe('showcase catalog drift check', () => {
  test('generated first-party identity catalog matches source manifests even without a static bake', () => {
    const sourceSlugs = slugsFromShowcaseDirs();
    expect([...SHOWCASE_SLUGS].sort()).toEqual(sourceSlugs);
    expect(FIRST_PARTY_CURATION.map((entry) => entry.slug).sort()).toEqual(sourceSlugs);
  });

  test('generated slugs match hosted showcase runtime directories', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;
    expect([...SHOWCASE_SLUGS].sort()).toEqual(staticRuntimeSlugs());
  });

  test('first-party slug set uses the generated curation manifest', () => {
    expect([...FIRST_PARTY_SHOWCASE_SLUGS].sort()).toEqual(
      FIRST_PARTY_CURATION.map((entry) => entry.slug).sort(),
    );
  });

  test('container curated apps match hosted showcase slugs', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;
    const arcadeGameSlugs = new Set<string>(ARCADE_GAME_SLUGS);
    const standaloneSlugs = staticRuntimeSlugs().filter((slug) => !arcadeGameSlugs.has(slug));
    expect(curatedApps.map((app) => app.slug).sort()).toEqual(standaloneSlugs);
    for (const slug of ARCADE_GAME_SLUGS) {
      expect(curatedApps.some((app) => app.slug === slug), `${slug} should be an Arcade engine, not a standalone app`).toBe(false);
    }
  });

  test('container dev URLs match each showcase Vite port', () => {
    const ports = new Map(portsFromShowcaseDirs());
    expect(new Set(ports.values()).size).toBe(ports.size);

    for (const app of curatedApps) {
      const port = ports.get(app.slug);
      expect(port, `${app.slug} should have a Vite dev port`).toBeDefined();
      expect(app.devUrl).toBe(`http://localhost:${port}/`);
    }
  });

  test('every showcase manifest declares canonical launch metadata', () => {
    for (const name of showcaseDirNames()) {
      const manifest = manifestFor(name);
      expect(manifest.slug, `${name} should declare slug`).toBe(slugFor(name));
      expect(typeof manifest.name, `${name} should declare name`).toBe('string');
      expect(typeof manifest.description, `${name} should declare description`).toBe('string');
      expect(typeof manifest.theme_color, `${name} should use theme_color`).toBe('string');
      expect(typeof manifest.background_color, `${name} should use background_color`).toBe('string');
    }
  });

  test('static runtime inventory has no stale or missing showcase directories', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;
    expect(staticRuntimeSlugs()).toEqual([...SHOWCASE_SLUGS].sort());
  });

  test('static showcase runtimes install the container local-db bridge before app modules', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;

    for (const slug of SHOWCASE_SLUGS) {
      const indexPath = join(STATIC_RUNTIME_DIR, slug, 'index.html');
      if (!existsSync(indexPath)) continue;
      const html = readFileSync(indexPath, 'utf8');
      const bridgeIndex = html.indexOf('data-shippie-container-local-db');
      const moduleIndex = html.indexOf('<script type="module"');
      expect(bridgeIndex, `${slug} should install container local DB bridge`).toBeGreaterThan(-1);
      expect(html, `${slug} should store the app id outside the hashed script body`).toContain('data-app-id=');
      expect(moduleIndex, `${slug} should load a module bundle`).toBeGreaterThan(-1);
      expect(bridgeIndex, `${slug} bridge should run before app module`).toBeLessThan(moduleIndex);
    }
  });

  test('arcade CSP permits only the hashed local-db bridge inline script', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;

    for (const slug of SHOWCASE_SLUGS) {
      const indexPath = join(STATIC_RUNTIME_DIR, slug, 'index.html');
      if (!existsSync(indexPath)) continue;
      const html = readFileSync(indexPath, 'utf8');
      if (!html.includes(ARCADE_CSP_INJECTION_MARKER)) continue;

      expect(html, `${slug} should include the local DB bridge hash in CSP`).toContain(
        CONTAINER_LOCAL_DB_BRIDGE_SCRIPT_HASH,
      );
      const scriptDirective = html.match(/script-src[^;"']*(?:'[^']*'|[^;"]*)*/)?.[0] ?? '';
      expect(scriptDirective, `${slug} should not broadly allow inline scripts`).not.toContain("'unsafe-inline'");

      const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter((match) => !/\bsrc\s*=/.test(match[1]))
        .map((match) => ({ attrs: match[1], body: match[2] }));
      expect(inlineScripts, `${slug} should only inline the container local DB bridge`).toHaveLength(1);
      expect(inlineScripts[0].attrs, `${slug} should mark the allowed inline bridge`).toContain(
        'data-shippie-container-local-db',
      );
      expect(inlineScripts[0].body, `${slug} should keep the hashed bridge body stable`).toBe(
        CONTAINER_LOCAL_DB_BRIDGE_SCRIPT,
      );
    }
  });

  test('static showcase local-db bridge retries pending requests until the host is ready', () => {
    if (!existsSync(STATIC_RUNTIME_DIR)) return;

    for (const slug of SHOWCASE_SLUGS) {
      const indexPath = join(STATIC_RUNTIME_DIR, slug, 'index.html');
      if (!existsSync(indexPath)) continue;
      const html = readFileSync(indexPath, 'utf8');
      expect(html, `${slug} bridge should repost pending db requests`).toContain('postPending(id)');
      expect(html, `${slug} bridge should clear the retry interval`).toContain('clearInterval(entry.interval)');
    }
  });

  test('showcase install precache stays empty', () => {
    expect(SHOWCASE_PRECACHE).toEqual([]);
  });

  test('catalog launcher tiles have real launch targets', () => {
    // Apps is now the home surface; catalog tiles live on /apps/browse.
    const homeSource = readFileSync(join(REPO_ROOT, 'apps', 'platform', 'src', 'routes', 'apps', 'browse', '+page.svelte'), 'utf8');
    const catalogLaunchers = [...homeSource.matchAll(/<App(?:Row|Card)[\s\S]*?\/>/g)].map((match) => match[0]);
    expect(catalogLaunchers.length).toBeGreaterThan(0);
    for (const launcher of catalogLaunchers) {
      expect(launcher, 'catalog AppRow/AppCard must navigate to its /run route').toContain('href={runHref(app.slug)}');
    }

    const savedDockSource = readFileSync(
      join(REPO_ROOT, 'apps', 'platform', 'src', 'lib', 'components', 'marketplace', 'SavedDock.svelte'),
      'utf8',
    );
    const savedDockRows = [...savedDockSource.matchAll(/<AppRow[\s\S]*?\/>/g)].map((match) => match[0]);
    expect(savedDockRows.length).toBeGreaterThan(0);
    for (const row of savedDockRows) {
      expect(row, 'saved dock AppRow must navigate to its /run route').toContain('href={runHref(app.slug)}');
    }
  });

  test('card launch controls keep a clickable box', () => {
    const cardSource = readFileSync(
      join(REPO_ROOT, 'apps', 'platform', 'src', 'lib', 'components', 'app-surface', 'AppCard.svelte'),
      'utf8',
    );
    expect(cardSource).not.toMatch(/\\.card-open\\s*{[^}]*display:\\s*contents/s);
  });

  test('tool primitives can recover from stalled enhanced navigation', () => {
    const launchSource = readFileSync(
      join(REPO_ROOT, 'apps', 'platform', 'src', 'lib', 'components', 'app-surface', 'use-app-launch.ts'),
      'utf8',
    );
    const rowSource = readFileSync(
      join(REPO_ROOT, 'apps', 'platform', 'src', 'lib', 'components', 'app-surface', 'AppRow.svelte'),
      'utf8',
    );
    const cardSource = readFileSync(
      join(REPO_ROOT, 'apps', 'platform', 'src', 'lib', 'components', 'app-surface', 'AppCard.svelte'),
      'utf8',
    );
    expect(launchSource).toContain('scheduleHardLaunchFallback(event)');
    expect(launchSource).toContain('window.location.assign(target)');
    expect(rowSource).toContain('onpointerdown={launch.warmLaunch}');
    expect(rowSource).toContain('ontouchstart={launch.warmLaunch}');
    expect(cardSource).toContain('onpointerdown={launch.warmLaunch}');
    expect(launchSource).not.toContain('defaultPrevented');
  });
});

function slugsFromShowcaseDirs(): string[] {
  return showcaseDirNames()
    .filter((name) => hasBuildScript(name))
    .map((name) => slugFor(name))
    .sort();
}

function staticRuntimeSlugs(): string[] {
  return readdirSync(STATIC_RUNTIME_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(join(STATIC_RUNTIME_DIR, entry.name, 'index.html')))
    .map((entry) => entry.name)
    .sort();
}

function showcaseDirNames(): string[] {
  return readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name.startsWith('showcase-'))
    .filter(isCompleteShowcaseDir)
    .sort();
}

function isCompleteShowcaseDir(name: string): boolean {
  return existsSync(join(APPS_DIR, name, 'shippie.json')) && existsSync(join(APPS_DIR, name, 'src', 'main.tsx'));
}

function hasBuildScript(name: string): boolean {
  const pkgPath = join(APPS_DIR, name, 'package.json');
  if (!existsSync(pkgPath)) return false;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
  return Boolean(pkg.scripts?.build);
}

function slugFor(name: string): string {
  const manifest = manifestFor(name);
  if (typeof manifest.slug === 'string' && manifest.slug.length > 0) return manifest.slug;
  return name.replace(/^showcase-/, '');
}

function manifestFor(name: string): Record<string, unknown> {
  const manifestPath = join(APPS_DIR, name, 'shippie.json');
  if (!existsSync(manifestPath)) return {};
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
}

function portsFromShowcaseDirs(): Array<[string, number]> {
  return readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name.startsWith('showcase-'))
    .filter(isCompleteShowcaseDir)
    .filter((name) => hasBuildScript(name))
    .map((name) => {
      const slug = slugFor(name);
      const viteConfig = readFileSync(join(APPS_DIR, name, 'vite.config.ts'), 'utf8');
      const match = /port:\s*(\d{4,5})/.exec(viteConfig);
      if (!match) throw new Error(`${name} is missing server.port in vite.config.ts`);
      return [slug, Number(match[1])] as [string, number];
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
