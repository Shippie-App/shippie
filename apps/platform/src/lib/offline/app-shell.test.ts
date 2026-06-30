import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const appHtml = () => readFileSync(new URL('../../app.html', import.meta.url), 'utf8');

describe('platform PWA app shell', () => {
  test('checks for service-worker updates on cold launch and resume paths', () => {
    const html = appHtml();

    expect(html).toContain("navigator.serviceWorker.register('/__shippie-pwa/sw.js'");
    expect(html).toContain("scheduleUpdateCheck('startup', true, 1200)");
    expect(html).toContain("window.addEventListener('focus'");
    expect(html).toContain("window.addEventListener('online'");
    expect(html).toContain("window.addEventListener('pageshow'");
    expect(html).toContain("scheduleUpdateCheck('visible', true, 250)");
    expect(html).toContain("requestUpdateCheck('interval', false)");
  });

  test('reloads smoothly when an updated service worker takes control', () => {
    const html = appHtml();

    expect(html).toContain('body[data-shell-refreshing="true"] #boot-loader');
    expect(html).toContain('function reloadForUpdatedWorker()');
    expect(html).toContain("document.body.dataset.shellRefreshing = 'true'");
    expect(html).toContain('location.reload();');
  });

  test('repairs a blank stale shell instead of hiding the loader forever', () => {
    const html = appHtml();

    expect(html).toContain("var BLANK_RECOVERY_KEY = 'shippie:blank-shell-recovered-once'");
    expect(html).toContain('function rootLooksReady()');
    expect(html).toContain('function recoverBlankShell()');
    expect(html).toContain('window.__shippieRecoverShell = recover');
    expect(html).toContain('setTimeout(recoverBlankShell, 4200)');
  });
});
