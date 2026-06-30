import { describe, test, expect } from 'bun:test';
import { assetUrl } from './asset-url.ts';

describe('assetUrl', () => {
  test('joins BASE_URL with the asset path', () => {
    const url = assetUrl('brand/chiwit-lotus.png');
    expect(url.endsWith('brand/chiwit-lotus.png')).toBe(true);
    expect(url.startsWith(import.meta.env.BASE_URL ?? '/')).toBe(true);
  });
  test('strips a leading slash so the base is never doubled', () => {
    const url = assetUrl('/brand/chiwit-lotus.png');
    expect(url.includes('//')).toBe(false);
    expect(url.endsWith('brand/chiwit-lotus.png')).toBe(true);
  });
  test('is a relative (same-origin) path, never an absolute origin', () => {
    const url = assetUrl('brand/chiwit-lotus.png');
    expect(url.startsWith('http://')).toBe(false);
    expect(url.startsWith('https://')).toBe(false);
    expect(url.startsWith('/')).toBe(true);
  });
});
