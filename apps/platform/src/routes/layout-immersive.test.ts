import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./+layout.svelte', import.meta.url)), 'utf8');

describe('layout immersive tool chrome', () => {
  it('suppresses global nav for full-screen tool routes', () => {
    expect(source).toContain('function isImmersiveAppRoute');
    expect(source).toContain("url.pathname.startsWith('/run')");
    expect(source).toContain('!isImmersiveAppRoute($page.url, $page.route.id)');
    expect(source).toContain('class:immersive-app-route={isImmersiveAppRoute($page.url, $page.route.id)}');
  });

  it('lets admin own its chrome without the public nav or footer', () => {
    expect(source).toContain('function isAdminRoute');
    expect(source).toContain("url.pathname === '/admin' || url.pathname.startsWith('/admin/')");
    expect(source).toContain('!isAdminRoute($page.url)');
    expect(source).toContain('&& !isAdminRoute(url)');
  });
});
