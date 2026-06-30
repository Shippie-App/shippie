import { describe, expect, it } from 'vitest';
import {
  appShareImagePath,
  isIngestablePresentationImageUrl,
  isStoredShareImageUrl,
  MAX_SHARE_IMAGE_BYTES,
  validatePresentationImageResponse,
} from './assets';

describe('isStoredShareImageUrl', () => {
  it('accepts only same-origin stored share thumbnail paths', () => {
    expect(isStoredShareImageUrl('/__shippie/app-share-images/a1/share.png')).toBe(true);
    expect(isStoredShareImageUrl('/__shippie/app-share-images/a1/share.webp')).toBe(true);
    expect(isStoredShareImageUrl('/__shippie/app-share-images/a1/share.jpg')).toBe(true);
    expect(isStoredShareImageUrl('/__shippie/app-share-images/a1/share.svg')).toBe(false);
    expect(isStoredShareImageUrl('/__shippie/app-share-images/a1/other.png')).toBe(false);
  });
});

describe('isIngestablePresentationImageUrl', () => {
  it('accepts external https URLs and rejects stored paths', () => {
    expect(isIngestablePresentationImageUrl('https://cdn.example.com/share.png')).toBe(true);
    expect(isIngestablePresentationImageUrl(appShareImagePath('a1', 'png'))).toBe(false);
  });

  it('rejects http and junk', () => {
    expect(isIngestablePresentationImageUrl('http://cdn.example.com/share.png')).toBe(false);
    expect(isIngestablePresentationImageUrl('not a url')).toBe(false);
  });
});

describe('validatePresentationImageResponse', () => {
  it('accepts png/webp/jpeg under the size cap', () => {
    expect(validatePresentationImageResponse('image/png', 1000)).toEqual({
      ok: true,
      ext: 'png',
      contentType: 'image/png',
    });
    expect(validatePresentationImageResponse('image/webp', 1000)).toMatchObject({ ok: true, ext: 'webp' });
    expect(validatePresentationImageResponse('image/jpeg; charset=binary', 1000)).toMatchObject({ ok: true, ext: 'jpg' });
  });

  it('rejects unsupported, empty, and oversized images', () => {
    expect(validatePresentationImageResponse('image/svg+xml', 100)).toEqual({ ok: false, reason: 'svg_not_supported' });
    expect(validatePresentationImageResponse('image/gif', 100)).toEqual({ ok: false, reason: 'unsupported_type' });
    expect(validatePresentationImageResponse('image/png', 0)).toEqual({ ok: false, reason: 'empty' });
    expect(validatePresentationImageResponse('image/png', MAX_SHARE_IMAGE_BYTES + 1)).toEqual({
      ok: false,
      reason: 'too_large',
    });
  });
});
