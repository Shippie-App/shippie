import { describe, test, expect } from 'bun:test';
import { assetUrl } from './asset-url.ts';

describe('assetUrl', () => {
  test('joins BASE_URL with the asset path', () => {
    const url = assetUrl('brand/palate-logo.png');
    expect(url.endsWith('brand/palate-logo.png')).toBe(true);
    expect(url.startsWith(import.meta.env.BASE_URL ?? '/')).toBe(true);
  });

  test('strips a leading slash so the base is never doubled', () => {
    const url = assetUrl('/brand/palate-logo.png');
    // No accidental '//' between base and path (the protocol-less single root
    // slash from BASE_URL must not become a double slash).
    expect(url.includes('//')).toBe(false);
    expect(url.endsWith('brand/palate-logo.png')).toBe(true);
  });

  test('is a relative (same-origin) path, never an absolute origin', () => {
    const url = assetUrl('brand/palate-logo.png');
    expect(url.startsWith('http://')).toBe(false);
    expect(url.startsWith('https://')).toBe(false);
    expect(url.startsWith('/')).toBe(true);
  });
});
