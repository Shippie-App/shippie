import { describe, expect, it } from 'vitest';
import { serveDrop } from './service';

function liveDb(entryPath: string, dropMode: 'preview' | 'live' = 'preview') {
  const row = {
    id: 'drp-abc123def456',
    privacy: 'shareable',
    state: 'live',
    active_version_id: 'drp-abc123def456_v1',
    entry_path: entryPath,
    drop_mode: dropMode,
    entry_kind: dropMode === 'live' ? 'live-site' : 'file',
    expires_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
    suspension_reason: null,
    storage_prefix: 'drops/drp-abc123def456/v1',
  };
  return {
    prepare() {
      return { bind() { return { first: async () => row, run: async () => ({}) }; } };
    },
  } as never;
}

function r2For(contentType: string, body = 'BYTES') {
  return {
    get: async () => ({ body: new Response(body).body, httpMetadata: { contentType }, size: body.length }),
  } as never;
}

describe('Drop universal viewers', () => {
  it('wraps a PNG share-link in a viewer (HTML shell), not raw bytes', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png'),
      r2: r2For('image/png'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    const html = await res.text();
    expect(html).toContain('raw=1'); // references the asset by URL, not base64
    expect(html.toLowerCase()).toContain('shippie');
  });

  it('?raw=1 serves the exact bytes with the real content-type + nosniff (no viewer)', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png'),
      r2: r2For('image/png', 'RAWPNGBYTES'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/?raw=1'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toBe('RAWPNGBYTES');
  });

  it('wraps an MP3 in the audio viewer', async () => {
    const res = await serveDrop({
      db: liveDb('song.mp3'),
      r2: r2For('audio/mpeg'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });
    expect(res.headers.get('content-type')).toContain('text/html');
    expect((await res.text()).toLowerCase()).toContain('audio');
  });

  it('wraps HTML drops in a sandboxed preview viewer', async () => {
    const res = await serveDrop({
      db: liveDb('index.html'),
      r2: r2For('text/html; charset=utf-8', '<!doctype html><h1>Mine</h1>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('Shippie');
    expect(html).toContain('Copy link');
    expect(html).toContain('Share');
    expect(html).toContain('Download');
    expect(html).toContain('<iframe');
    expect(html).toContain('sandbox=""');
    expect(html).toContain('raw=1');
    expect(html).toContain('preview=1');
    expect(html).not.toContain('<h1>Mine</h1>');
    expect(res.headers.get('content-security-policy')).toBeTruthy();
  });

  it('wraps Live Drop HTML in a running Shippie live shell', async () => {
    const res = await serveDrop({
      db: liveDb('index.html', 'live'),
      r2: r2For('text/html; charset=utf-8', '<!doctype html><script>window.ok=1</script>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('Live');
    expect(html).toContain('Download source');
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).toContain('raw=1');
    expect(html).not.toContain('<script>window.ok=1</script>');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("frame-src 'self'");
    expect(csp).not.toContain('sandbox allow-scripts');
  });

  it('gives raw Live Drop HTML a script-enabled isolated runtime CSP', async () => {
    const res = await serveDrop({
      db: liveDb('index.html', 'live'),
      r2: r2For('text/html; charset=utf-8', '<!doctype html><script>window.ok=1</script>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/?raw=1&live=1'),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<!doctype html><script>window.ok=1</script>');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).toContain("form-action 'none'");
    expect(csp).not.toContain("script-src 'none'");
  });

  it('allows raw HTML only as a same-origin sandbox preview source', async () => {
    const res = await serveDrop({
      db: liveDb('index.html'),
      r2: r2For('text/html; charset=utf-8', '<!doctype html><h1>Mine</h1>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/?raw=1&preview=1'),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<!doctype html><h1>Mine</h1>');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain('sandbox');
    expect(csp).not.toContain('frame-ancestors');
    expect(csp).not.toContain("frame-ancestors 'none'");
  });

  it('fires the viewer on the canonical entry URL (/<id>/photo.png), not just bare root', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png'),
      r2: r2For('image/png'),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/photo.png'),
    });
    expect(res.headers.get('content-type')).toContain('text/html'); // viewer, not raw
    expect((await res.text())).toContain('raw=1');
  });

  it('serves a NON-entry sub-asset as raw bytes, no viewer', async () => {
    const res = await serveDrop({
      db: liveDb('index.html'), // entry is html; photo.png is a sub-asset
      r2: r2For('image/png', 'SUBASSET'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/photo.png'),
    });
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(await res.text()).toBe('SUBASSET');
  });
});
