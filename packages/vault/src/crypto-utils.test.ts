import { describe, expect, it } from 'bun:test';
import { b64url, unb64url, randomBytes, sha256, hkdf, timingSafeEqual, utf8 } from './crypto-utils';

describe('crypto-utils', () => {
  it('b64url round-trips', () => {
    const x = new Uint8Array([0, 1, 2, 250, 251, 255]);
    expect(unb64url(b64url(x))).toEqual(x);
  });
  it('b64url has no +/= chars', () => {
    expect(b64url(new Uint8Array([255, 255, 255]))).not.toMatch(/[+/=]/);
  });
  it('randomBytes length', () => {
    expect(randomBytes(32).length).toBe(32);
  });
  it('sha256 known vector (empty)', async () => {
    expect(b64url(await sha256(new Uint8Array()))).toBe('47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU');
  });
  it('hkdf is deterministic + length', async () => {
    const a = await hkdf(utf8('ikm'), utf8('salt'), 'info', 32);
    const b = await hkdf(utf8('ikm'), utf8('salt'), 'info', 32);
    expect(a).toEqual(b);
    expect(a.length).toBe(32);
  });
  it('hkdf differs by info', async () => {
    const a = await hkdf(utf8('ikm'), utf8('salt'), 'a', 32);
    const b = await hkdf(utf8('ikm'), utf8('salt'), 'b', 32);
    expect(a).not.toEqual(b);
  });
  it('timingSafeEqual', () => {
    expect(timingSafeEqual(utf8('abc'), utf8('abc'))).toBe(true);
    expect(timingSafeEqual(utf8('abc'), utf8('abd'))).toBe(false);
    expect(timingSafeEqual(utf8('ab'), utf8('abc'))).toBe(false);
  });
});
