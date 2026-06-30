import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { GET } from './+server';
import { buildGolazoOgSvg } from './golazo-og-svg';

const STATIC_DIR = fileURLToPath(new URL('../../../../../static/__shippie/', import.meta.url));

/**
 * Stand-in event: no platform binding (no ASSETS) and an event.fetch that
 * serves the real static wasm/font from disk — the same injection seam the
 * Worker uses, fed from the filesystem rather than Workers Assets.
 */
function eventFor(params: Record<string, string> = {}): Parameters<typeof GET>[0] {
  const url = new URL('https://shippie.app/api/golazo/og');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return {
    url,
    platform: undefined,
    fetch: (async (input: RequestInfo | URL) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : new URL(input.url).pathname;
      if (path === '/__shippie/resvg.wasm') {
        return new Response(new Uint8Array(await readFile(`${STATIC_DIR}resvg.wasm`)));
      }
      if (path === '/__shippie/og-font.ttf') {
        return new Response(new Uint8Array(await readFile(`${STATIC_DIR}og-font.ttf`)));
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch,
  } as unknown as Parameters<typeof GET>[0];
}

describe('GET /api/golazo/og', () => {
  test('returns a real PNG with correct content-type', async () => {
    const response = await GET(eventFor());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toContain('max-age=86400');

    // Validate PNG magic bytes: \x89 P N G
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50); // P
    expect(bytes[2]).toBe(0x4e); // N
    expect(bytes[3]).toBe(0x47); // G
  });

  test('returns PNG for mycall type', async () => {
    const response = await GET(eventFor({ type: 'mycall', champ: 'Brazil', flag: '🇧🇷' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
  });

  test('returns PNG for receipts type', async () => {
    const response = await GET(eventFor({ type: 'receipts', line: 'I told you so', name: 'The Group' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
  });

  test('returns PNG for outsidebet type', async () => {
    const response = await GET(eventFor({ type: 'outsidebet', ob: 'Morocco', pct: '12', bonus: '60' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
  });
});

describe('buildGolazoOgSvg', () => {
  test('produces a valid SVG string for the default (mycall) layout', () => {
    const svg = buildGolazoOgSvg(new URLSearchParams());
    expect(svg).toContain('<svg');
    expect(svg).toContain('GOLAZO');
    expect(svg).toContain('shippie.app/golazo');
    expect(svg).toContain('MY WINNER IS');
  });

  test('escapes HTML entities in user-supplied params', () => {
    // champ is uppercased in the SVG, so <script> → <SCRIPT> → &lt;SCRIPT&gt;
    const svg = buildGolazoOgSvg(new URLSearchParams({ type: 'mycall', champ: '<script>', name: '"evil"' }));
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<SCRIPT>');
    expect(svg).toContain('&lt;SCRIPT&gt;');
    expect(svg).toContain('&quot;evil&quot;');
  });

  test('renders the receipts layout', () => {
    const svg = buildGolazoOgSvg(new URLSearchParams({ type: 'receipts', line: 'The table speaks.' }));
    expect(svg).toContain('THE RECEIPTS');
    expect(svg).toContain('The table speaks.');
  });

  test('renders the outsidebet layout', () => {
    const svg = buildGolazoOgSvg(new URLSearchParams({ type: 'outsidebet', ob: 'Japan', pct: '5' }));
    expect(svg).toContain('JAPAN');
    expect(svg).toContain('5% called it');
  });
});
