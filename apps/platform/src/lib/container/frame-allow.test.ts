import { describe, expect, test } from 'vitest';
import { frameAllowFromCapabilities } from './frame-allow';
import { SHIPPIE_PERMISSIONS_SCHEMA } from '@shippie/app-package-contract';
import type { AppPermissions } from '@shippie/app-package-contract';

/** Minimal capabilities with no media declarations */
const noMediaCaps: AppPermissions['capabilities'] = {
  localDb: { enabled: true, namespace: 'test' },
  feedback: { enabled: true },
};

/** Capabilities with all three media permissions declared */
const fullMediaCaps: AppPermissions['capabilities'] = {
  ...noMediaCaps,
  media: { camera: true, microphone: true, geolocation: true },
};

/** Camera-only app */
const cameraOnlyCaps: AppPermissions['capabilities'] = {
  ...noMediaCaps,
  media: { camera: true },
};

describe('frameAllowFromCapabilities — least-privilege allow= derivation', () => {
  test('app with no declared media caps gets ONLY the safe baseline', () => {
    const allow = frameAllowFromCapabilities(noMediaCaps);
    expect(allow).toContain('clipboard-write');
    expect(allow).toContain('fullscreen');
    expect(allow).not.toContain('camera');
    expect(allow).not.toContain('microphone');
    expect(allow).not.toContain('geolocation');
    expect(allow).not.toContain('clipboard-read');
  });

  test('baseline always contains clipboard-write and fullscreen', () => {
    const allow = frameAllowFromCapabilities({});
    expect(allow.split('; ')).toContain('clipboard-write');
    expect(allow.split('; ')).toContain('fullscreen');
  });

  test('camera declared → camera token included', () => {
    const allow = frameAllowFromCapabilities(cameraOnlyCaps);
    expect(allow).toContain('camera');
    expect(allow).not.toContain('microphone');
    expect(allow).not.toContain('geolocation');
  });

  test('microphone declared → microphone token included, camera not', () => {
    const allow = frameAllowFromCapabilities({
      ...noMediaCaps,
      media: { microphone: true },
    });
    expect(allow).toContain('microphone');
    expect(allow).not.toContain('camera');
    expect(allow).not.toContain('geolocation');
  });

  test('geolocation declared → geolocation token included', () => {
    const allow = frameAllowFromCapabilities({
      ...noMediaCaps,
      media: { geolocation: true },
    });
    expect(allow).toContain('geolocation');
    expect(allow).not.toContain('camera');
    expect(allow).not.toContain('microphone');
  });

  test('all three media permissions declared → all three tokens present', () => {
    const allow = frameAllowFromCapabilities(fullMediaCaps);
    const tokens = allow.split('; ');
    expect(tokens).toContain('camera');
    expect(tokens).toContain('microphone');
    expect(tokens).toContain('geolocation');
    expect(tokens).toContain('clipboard-write');
    expect(tokens).toContain('fullscreen');
  });

  test('clipboard-read is NOT in baseline and is not added without media declaration', () => {
    const allow = frameAllowFromCapabilities(noMediaCaps);
    expect(allow).not.toContain('clipboard-read');
  });

  test('format: tokens are semicolon-space separated', () => {
    const allow = frameAllowFromCapabilities(cameraOnlyCaps);
    // No double semicolons, no trailing semicolons
    expect(allow).not.toMatch(/;;/);
    expect(allow).not.toMatch(/;$/);
    // All tokens are non-empty after splitting
    const tokens = allow.split('; ');
    expect(tokens.every((t) => t.length > 0)).toBe(true);
  });
});
