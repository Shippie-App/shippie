import { describe, test, expect } from 'bun:test';
import { lotusImgProps, LOTUS_ASSET } from './LotusMark.tsx';
import { assetUrl } from '../lib/asset-url.ts';

describe('lotusImgProps', () => {
  test('resolves the lotus under the runtime base, not a root-relative literal', () => {
    const { src } = lotusImgProps({});
    expect(src).toBe(assetUrl(LOTUS_ASSET));
    expect(src.endsWith('brand/chiwit-lotus.png')).toBe(true);
    expect(src.startsWith(import.meta.env.BASE_URL ?? '/')).toBe(true);
    expect(src.startsWith('http')).toBe(false);
  });
  test('decorative (aria-hidden, empty alt) when no label', () => {
    const p = lotusImgProps({});
    expect((p as { 'aria-hidden'?: boolean })['aria-hidden']).toBe(true);
    expect(p.alt).toBe('');
  });
  test('accessible (alt, not aria-hidden) when label given', () => {
    const p = lotusImgProps({ label: 'lotus bloom' });
    expect(p.alt).toBe('lotus bloom');
    expect('aria-hidden' in p).toBe(false);
  });
  test('bloom toggles the bloom class', () => {
    expect(lotusImgProps({ bloom: true }).className.includes('chiwit-lotus--bloom')).toBe(true);
    expect(lotusImgProps({}).className.includes('chiwit-lotus--bloom')).toBe(false);
  });
  test('size sets square dims; merges extra className', () => {
    const p = lotusImgProps({ size: 40, className: 'chiwit-stem__lotus' });
    expect(p.width).toBe(40);
    expect(p.height).toBe(40);
    expect(p.className.includes('chiwit-stem__lotus')).toBe(true);
    expect(p.className.includes('chiwit-lotus')).toBe(true);
  });
});
