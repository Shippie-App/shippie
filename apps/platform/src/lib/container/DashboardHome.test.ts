import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./DashboardHome.svelte', import.meta.url), 'utf8');

describe('DashboardHome Apps landing (guardrail)', () => {
  test('wraps in SpatialBG with register="primary"', () => {
    expect(src).toContain('SpatialBG');
    expect(src).toContain('register="primary"');
  });

  test('uses PageHeader with title="Apps"', () => {
    expect(src).toContain('PageHeader');
    expect(src).toContain('title="Apps"');
  });

  test('keeps saved and recent apps first, then browse discovery', () => {
    expect(src).toContain("AppSection('Running'");
    expect(src).toContain("AppSection('Saved'");
    expect(src).toContain("AppSection('Recent'");
    expect(src).toContain("AppSection('Browse apps'");
    expect(src).toContain('discoveryRows');
    expect(src).toContain('discoverApps.filter');
  });

  test('uses the compact AppRow list with descriptions as captions', () => {
    expect(src).toContain('AppRow');
    expect(src).toContain('railAppToDisplay');
    expect(src).toContain('captionFor');
    expect(src).toContain('app.description');
    expect(src).toContain('class="app-list"');
    expect(src).not.toContain('class="quick-strip"');
    expect(src).not.toContain('class="focus-card"');
  });

  test('EmptyState shown when no personal apps are available', () => {
    expect(src).toContain('EmptyState');
    expect(src).toContain('hasPersonalRows');
    expect(src).toContain('No saved apps yet.');
    expect(src).not.toContain('class="add-btn"');
  });

  test('prod data/handlers preserved — onOpenApp / onSaveApp / onCloseApp / onRemoveSavedApp / onForgetRecent', () => {
    expect(src).toContain('onOpenApp');
    expect(src).toContain('onSaveApp');
    expect(src).toContain('onCloseApp');
    expect(src).toContain('onRemoveSavedApp');
    expect(src).toContain('onForgetRecent');
  });

  test('prod internals preserved — AppRow / appState / railAppToDisplay / stateForApp', () => {
    expect(src).toContain('AppRow');
    expect(src).toContain('appState');
    expect(src).toContain('railAppToDisplay');
    expect(src).toContain('stateForApp');
  });

  test('actions reachable — open / close / remove / forget wired to handlers', () => {
    expect(src).toContain('onOpenApp(app.slug)');
    expect(src).toContain('onSaveApp!(app.slug)');
    expect(src).toContain('onCloseApp!(app.slug)');
    expect(src).toContain('onRemoveSavedApp!(app.slug)');
    expect(src).toContain('onForgetRecent!(app.slug)');
  });

  test('no raw hex colours in style block — only lumen token references', () => {
    // Extract style block
    const styleMatch = src.match(/<style>([\s\S]*?)<\/style>/);
    const style = styleMatch?.[1] ?? '';
    // No bare hex — lumen tokens only (rgba/radial-gradient are allowed for bloom/shadow FX)
    // Bare hex like #fff or #3a2b1c must not appear outside rgba/color-mix wrappers
    expect(style).not.toMatch(/(?<!rgba\()(?<![0-9a-fA-F])#[0-9a-fA-F]{3,6}\b/);
    // All font-family declarations must reference a var(--lumen-*) token
    const fontFamilyRules = [...style.matchAll(/font-family\s*:\s*([^;]+)/g)].map((m) => m[1].trim());
    for (const val of fontFamilyRules) {
      expect(val).toMatch(/^var\(--lumen-/);
    }
  });

  test('no legacy dock-tile-grid only mode — no view-toggle or manage mode', () => {
    expect(src).not.toContain('class="view-toggle"');
    expect(src).not.toMatch(/dockView\s*=\s*\$state/);
    expect(src).not.toContain('class="dock-row-list"');
  });

  test('dock group sources feed one deduped apps landing', () => {
    expect(src).toContain('dockGroups.open');
    expect(src).toContain('dockGroups.saved');
    expect(src).toContain('dockGroups.recent');
    expect(src).toContain('const shownSlugs = $derived.by');
    expect(src).toContain('!shownSlugs.has(app.slug)');
  });
});
