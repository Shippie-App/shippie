import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const packageTokens = readFileSync(new URL('../../../../../packages/design-tokens/src/tokens.css', import.meta.url), 'utf8');
const dockPage = readFileSync(new URL('../../routes/dock/+page.svelte', import.meta.url), 'utf8');
const dashboardHome = readFileSync(new URL('../container/DashboardHome.svelte', import.meta.url), 'utf8');
const appsPage = readFileSync(new URL('../../routes/apps/browse/+page.svelte', import.meta.url), 'utf8');
const floatingDock = readFileSync(new URL('../components/ui/FloatingDock.svelte', import.meta.url), 'utf8');
const bottomDock = readFileSync(new URL('../components/layout/BottomDock.svelte', import.meta.url), 'utf8');

describe('mobile composition rules', () => {
  test('defines device gutters and floating navigation clearance in tokens', () => {
    for (const source of [tokens, packageTokens]) {
      expect(source).toContain('--mobile-page-gutter');
      expect(source).toContain('--mobile-page-gutter-right');
      expect(source).toContain('--mobile-dock-clearance');
      expect(source).toContain('--sg-r-none');
      expect(source).toContain('readable content never touches device glass');
    }
  });

  test('global wrappers use the mobile gutter on phone viewports', () => {
    expect(tokens).toContain('@media (max-width: 640px)');
    expect(tokens).toContain('padding-left: var(--mobile-page-gutter)');
    expect(tokens).toContain('padding-right: var(--mobile-page-gutter-right)');
  });

  test('Apps home keeps its gutter and clears the floating nav on mobile', () => {
    expect(dockPage).toContain('var(--mobile-page-gutter)');
    expect(dockPage).toContain('var(--mobile-page-gutter-right)');
    expect(dockPage).toContain('var(--mobile-dock-clearance)');
    expect(dockPage).not.toContain('padding-right: 0;\n      padding-left: 0;');
  });

  test('Apps overflow and Browse do not end under the floating nav', () => {
    expect(dashboardHome).toContain('var(--mobile-dock-clearance)');
    expect(appsPage).toContain('var(--mobile-dock-clearance)');
    expect(appsPage).toContain('scroll-padding-left: var(--mobile-page-gutter)');
  });

  test('the floating dock masks readable content underneath without increasing blur', () => {
    expect(floatingDock).toContain('.floating-dock::before');
    expect(floatingDock).toContain('rgba(14, 11, 9, 0.72)');
    expect(floatingDock).toContain('blur(var(--glass-blur))');
  });

  test('the mobile bottom dock owns a full bottom lane, not just a translucent pill', () => {
    expect(bottomDock).toContain('.bottom-dock::before');
    expect(bottomDock).toContain('top: -86px');
    expect(bottomDock).toContain('contain: layout;');
    expect(bottomDock).not.toContain('contain: layout paint');
  });
});
