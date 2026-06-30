import { describe, it, expect } from 'vitest';

import { encodeQr, toQrSvg } from './qr';

describe('encodeQr — minimal byte-mode QR encoder', () => {
  it('encodes a short URL into a square module matrix', () => {
    const m = encodeQr('https://drops.shippie.app/drp-aaaaaaaaaaaa#key=abc');
    // Square matrix of boolean modules.
    expect(m.size).toBeGreaterThan(0);
    expect(m.modules.length).toBe(m.size);
    expect(m.modules[0].length).toBe(m.size);
    // A QR code version is (17 + 4*version) modules per side; always odd-ish 21+.
    expect((m.size - 17) % 4).toBe(0);
    expect(m.size).toBeGreaterThanOrEqual(21);
  });

  it('is deterministic — the same string yields the same matrix', () => {
    const a = encodeQr('hello-shippie');
    const b = encodeQr('hello-shippie');
    expect(a.size).toBe(b.size);
    expect(JSON.stringify(a.modules)).toBe(JSON.stringify(b.modules));
  });

  it('places the three finder patterns (dark 7x7 ring corners)', () => {
    const { modules, size } = encodeQr('finder-check');
    // Top-left finder: outer ring dark, inner gap light at (1,1), core dark at (3,3).
    expect(modules[0][0]).toBe(true);
    expect(modules[1][1]).toBe(false);
    expect(modules[3][3]).toBe(true);
    // Top-right finder origin.
    expect(modules[0][size - 7]).toBe(true);
    // Bottom-left finder origin.
    expect(modules[size - 7][0]).toBe(true);
  });

  it('grows the version with longer input', () => {
    const small = encodeQr('x');
    const big = encodeQr('x'.repeat(200));
    expect(big.size).toBeGreaterThan(small.size);
  });
});

describe('toQrSvg', () => {
  it('returns a non-empty inline SVG for the full #key link', () => {
    const svg = toQrSvg('https://drops.shippie.app/drp-1/#key=AbC_123');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('viewBox');
    // It draws dark modules as rect/path fill — there must be drawn geometry.
    expect(svg.length).toBeGreaterThan(200);
  });

  it('is deterministic for a given string', () => {
    const a = toQrSvg('same-input');
    const b = toQrSvg('same-input');
    expect(a).toBe(b);
  });

  it('honours a custom size hint on the root svg', () => {
    const svg = toQrSvg('sizing', { size: 240 });
    expect(svg).toMatch(/width="240"/);
    expect(svg).toMatch(/height="240"/);
  });
});
