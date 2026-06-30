import { describe, expect, test } from 'vitest';
import { ICON_URL_HOST, isValidIconUrl } from './icon-url-guard';

const iconUrl = (path: string, protocol = 'https:') => `${protocol}//${ICON_URL_HOST}${path}`;

describe('isValidIconUrl', () => {
  test('accepts same-origin app icon paths from the current uploader', () => {
    expect(isValidIconUrl('/__shippie/app-icons/app-1/icon.png')).toBe(true);
    expect(isValidIconUrl('/__shippie/app-icons/app-1/icon.webp')).toBe(true);
    expect(isValidIconUrl('/__shippie/app-icons/app-1/icon.jpg')).toBe(true);
  });

  test('accepts https URLs on the platform R2 host', () => {
    expect(isValidIconUrl(iconUrl('/icons/my-app/abc123.png'))).toBe(true);
    expect(isValidIconUrl(iconUrl('/icons/my-app/abc123.svg'))).toBe(true);
    expect(isValidIconUrl(iconUrl('/icons/my-app/abc123.webp'))).toBe(true);
  });

  test('rejects javascript: scheme URLs', () => {
    expect(isValidIconUrl('javascript:alert(1)')).toBe(false);
    expect(isValidIconUrl(`javascript://${ICON_URL_HOST}/foo`)).toBe(false);
  });

  test('rejects http: (non-TLS) URLs', () => {
    expect(isValidIconUrl(iconUrl('/icons/my-app/abc123.png', 'http:'))).toBe(false);
  });

  test('rejects https URLs on external hosts', () => {
    expect(isValidIconUrl('https://evil.example.com/icon.png')).toBe(false);
    expect(isValidIconUrl(`https://${ICON_URL_HOST}.attacker.com/icons/x.png`)).toBe(false);
  });

  test('rejects data: URIs', () => {
    expect(isValidIconUrl('data:image/png;base64,abc')).toBe(false);
  });

  test('rejects non-URL strings', () => {
    expect(isValidIconUrl('')).toBe(false);
    expect(isValidIconUrl('not-a-url')).toBe(false);
  });
});
