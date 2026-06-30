import { describe, expect, it } from 'vitest';
import { classifyBrowser, classifyDevice, isDocumentNavigation } from './visit-record';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
  ipad:
    'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/604.1',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0 Safari/537.36',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  desktopSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  firefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  edge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0',
};

describe('visit-record classification', () => {
  it('classifies device class coarsely', () => {
    expect(classifyDevice(UA.iphoneSafari)).toBe('mobile');
    expect(classifyDevice(UA.androidChrome)).toBe('mobile');
    expect(classifyDevice(UA.ipad)).toBe('tablet');
    expect(classifyDevice(UA.androidTablet)).toBe('tablet');
    expect(classifyDevice(UA.desktopChrome)).toBe('desktop');
    expect(classifyDevice('')).toBe('desktop');
  });

  it('classifies browser class, treating Chromium engines as chromium', () => {
    expect(classifyBrowser(UA.desktopChrome)).toBe('chromium');
    expect(classifyBrowser(UA.edge)).toBe('chromium');
    expect(classifyBrowser(UA.androidChrome)).toBe('chromium');
    expect(classifyBrowser(UA.firefox)).toBe('firefox');
    expect(classifyBrowser(UA.desktopSafari)).toBe('safari');
    expect(classifyBrowser(UA.iphoneSafari)).toBe('safari');
    expect(classifyBrowser('curl/8.0')).toBe('other');
  });
});

describe('isDocumentNavigation', () => {
  function req(headers: Record<string, string>, method = 'GET'): Request {
    return new Request('https://app.shippie.app/', { method, headers });
  }

  it('is true for a document navigation', () => {
    expect(isDocumentNavigation(req({ 'sec-fetch-dest': 'document' }))).toBe(true);
  });

  it('is false for asset subresources', () => {
    expect(isDocumentNavigation(req({ 'sec-fetch-dest': 'script' }))).toBe(false);
    expect(isDocumentNavigation(req({ 'sec-fetch-dest': 'image' }))).toBe(false);
  });

  it('falls back to Accept when Sec-Fetch-Dest is absent', () => {
    expect(isDocumentNavigation(req({ accept: 'text/html,application/xhtml+xml' }))).toBe(true);
    expect(isDocumentNavigation(req({ accept: 'application/json' }))).toBe(false);
  });

  it('is false for non-GET methods', () => {
    expect(isDocumentNavigation(req({ 'sec-fetch-dest': 'document' }, 'POST'))).toBe(false);
  });
});
