import { describe, expect, it } from 'vitest';
import { serveDrop } from './service';

function fakeDb(privacy: 'shareable' | 'sealed') {
  const row = {
    id: 'drp-abc123def456',
    privacy,
    state: 'live',
    active_version_id: 'drp-abc123def456_v1',
    entry_path: 'index.html',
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

function fakeR2() {
  return {
    get: async () => ({
      body: new Response('<!doctype html><title>x</title>').body,
      httpMetadata: { contentType: 'text/html; charset=utf-8' },
    }),
  } as never;
}

async function cspFor(privacy: 'shareable' | 'sealed'): Promise<string> {
  const res = await serveDrop({
    db: fakeDb(privacy),
    r2: fakeR2(),
    id: 'drp-abc123def456',
    request: new Request('https://drops.shippie.app/drp-abc123def456/'),
  });
  return res.headers.get('content-security-policy') ?? '';
}

describe('Drop CSP isolation', () => {
  it('shareable Drops are sandboxed to an opaque origin (no allow-same-origin) and cannot fetch out', async () => {
    const csp = await cspFor('shareable');
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain('report-uri');
  });

  it('sealed Drops block all network and report violations', async () => {
    const csp = await cspFor('sealed');
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain('report-uri');
  });
});
