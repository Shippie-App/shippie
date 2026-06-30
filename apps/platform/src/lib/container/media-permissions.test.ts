/**
 * Regression guard for the `permissions[] → capabilities.media → allow=`
 * wiring. Commit 6f01c703 made the iframe `allow=` derive from
 * `capabilities.media`, but `localPermissions` never populated it from a
 * declared `permissions` array, so every curated app dropped to baseline and
 * lost camera/microphone/geolocation. These tests pin the wiring.
 */
import { describe, expect, test } from 'vitest';
import { localPermissions, curatedApps } from './state';
import { frameAllowFromCapabilities } from './frame-allow';

describe('localPermissions — permissions[] → capabilities.media', () => {
  test('camera permission → media.camera + camera in allow=', () => {
    const perms = localPermissions('cam-app', undefined, ['camera']);
    expect(perms.capabilities.media?.camera).toBe(true);
    expect(perms.capabilities.media?.microphone).toBeUndefined();
    expect(perms.capabilities.media?.geolocation).toBeUndefined();
    expect(frameAllowFromCapabilities(perms.capabilities)).toContain('camera');
  });

  test('microphone permission → media.microphone + microphone in allow=', () => {
    const perms = localPermissions('mic-app', undefined, ['microphone']);
    expect(perms.capabilities.media?.microphone).toBe(true);
    expect(perms.capabilities.media?.camera).toBeUndefined();
    expect(frameAllowFromCapabilities(perms.capabilities)).toContain('microphone');
  });

  test('mic alias maps to microphone', () => {
    const perms = localPermissions('mic-app', undefined, ['mic']);
    expect(perms.capabilities.media?.microphone).toBe(true);
  });

  test('geolocation permission → media.geolocation + geolocation in allow=', () => {
    const perms = localPermissions('geo-app', undefined, ['geolocation']);
    expect(perms.capabilities.media?.geolocation).toBe(true);
    expect(frameAllowFromCapabilities(perms.capabilities)).toContain('geolocation');
  });

  test('location alias maps to geolocation', () => {
    const perms = localPermissions('geo-app', undefined, ['location']);
    expect(perms.capabilities.media?.geolocation).toBe(true);
  });

  test('empty permissions → no media → only baseline tokens', () => {
    const perms = localPermissions('plain-app', undefined, []);
    expect(perms.capabilities.media).toBeUndefined();
    const allow = frameAllowFromCapabilities(perms.capabilities);
    expect(allow).not.toContain('camera');
    expect(allow).not.toContain('microphone');
    expect(allow).not.toContain('geolocation');
    expect(allow).toContain('clipboard-write');
    expect(allow).toContain('fullscreen');
  });

  test('no permissions arg at all → no media (back-compat)', () => {
    const perms = localPermissions('plain-app');
    expect(perms.capabilities.media).toBeUndefined();
  });

  test('unknown permission tokens are ignored, do not crash', () => {
    const perms = localPermissions('odd-app', undefined, ['camera', 'bluetooth', 'nfc']);
    expect(perms.capabilities.media?.camera).toBe(true);
    expect(perms.capabilities.media?.microphone).toBeUndefined();
  });
});

describe('curated registry — real affected apps keep their feature', () => {
  function allowFor(slug: string): string {
    const app = curatedApps.find((a) => a.slug === slug);
    if (!app) throw new Error(`curated app not found: ${slug}`);
    return frameAllowFromCapabilities(app.permissions.capabilities);
  }

  test('pantry-scanner resolves through registry with camera', () => {
    expect(allowFor('pantry-scanner')).toContain('camera');
  });

  test('voice-memo resolves with microphone', () => {
    expect(allowFor('voice-memo')).toContain('microphone');
  });

  test('atlas resolves with geolocation', () => {
    expect(allowFor('atlas')).toContain('geolocation');
  });

  test('restaurant-memory resolves with geolocation', () => {
    expect(allowFor('restaurant-memory')).toContain('geolocation');
  });

  test('a non-media app (lift) drops to baseline only', () => {
    const allow = allowFor('lift');
    expect(allow).not.toContain('camera');
    expect(allow).not.toContain('microphone');
    expect(allow).not.toContain('geolocation');
  });
});
