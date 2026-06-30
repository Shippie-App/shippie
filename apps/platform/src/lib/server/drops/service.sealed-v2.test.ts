import { describe, expect, it } from 'vitest';
import { createDrop, sealedLoaderCsp, SEALED_V2_MEDIA_MAX_BYTES } from './service';

/**
 * A fake D1 that records the INSERT into `drops` so we can assert the written
 * seal_version / scan_status / format_group / mime columns, and answers the
 * rate-limit COUNT queries with 0.
 */
function fakeDb(captured: { insertDropArgs?: unknown[] }) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          if (sql.includes('INSERT INTO drops')) captured.insertDropArgs = args;
          return {
            __sql: sql,
            __args: args,
            first: async () => (sql.includes('COUNT(*) AS c') ? { c: 0 } : null),
            run: async () => ({}),
          };
        },
      };
    },
    batch: async () => [],
  } as never;
}

const meta = {
  sealId: 'seal-1',
  mime: 'application/pdf',
  name: 'invoice.pdf',
  size: 1234,
  formatGroup: 'Documents',
};

describe('createDrop v2 (sealed-from-Shippie)', () => {
  it('stores ciphertext, skips content scan, records client-scanned + seal_version 2 + format metadata', async () => {
    const captured: { insertDropArgs?: unknown[] } = {};
    const putKeys: string[] = [];
    const r2 = {
      put: async (key: string) => {
        putKeys.push(key);
        return null;
      },
    } as never;

    const result = await createDrop({
      db: fakeDb(captured),
      r2,
      files: [{ path: 'sealed.json', bytes: new TextEncoder().encode('{"v":2,"ct":"opaque"}') }],
      sealVersion: 2,
      meta,
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe(201);
    expect(result.url).toBe(`https://drops.shippie.app/${result.id}/`);
    expect(result.url).not.toContain('sealed.json');
    // The single envelope object is stored under the version prefix.
    expect(putKeys).toEqual(['drops/' + result.id + '/v1/sealed.json']);
    // The INSERT carries scan_status='client-scanned', seal_version=2, format/mime.
    const args = captured.insertDropArgs ?? [];
    expect(args).toContain('client-scanned');
    expect(args).toContain(2);
    expect(args).toContain('Documents');
    expect(args).toContain('application/pdf');
  });

  it('rejects when the v2 meta is missing', async () => {
    const result = await createDrop({
      db: fakeDb({}),
      r2: { put: async () => null } as never,
      files: [{ path: 'sealed.json', bytes: new Uint8Array([1, 2, 3]) }],
      sealVersion: 2,
      publicOrigin: 'https://shippie.app',
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid_sealed_drop');
  });

  it('enforces a tighter media cap for audio/video format groups', async () => {
    const result = await createDrop({
      db: fakeDb({}),
      r2: { put: async () => null } as never,
      files: [{ path: 'sealed.json', bytes: new Uint8Array(SEALED_V2_MEDIA_MAX_BYTES + 1) }],
      sealVersion: 2,
      meta: { ...meta, mime: 'video/mp4', name: 'clip.mp4', formatGroup: 'Audio & video' },
      publicOrigin: 'https://shippie.app',
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(413);
  });

  it('keeps the 50MB cap for non-media v2 formats (a 16MB pdf is fine)', async () => {
    const captured: { insertDropArgs?: unknown[] } = {};
    const result = await createDrop({
      db: fakeDb(captured),
      r2: { put: async () => null } as never,
      // 16MB > the 15MB media cap but < the 50MB authed cap.
      files: [{ path: 'sealed.json', bytes: new Uint8Array(16 * 1024 * 1024) }],
      sealVersion: 2,
      meta,
      ownerUserId: 'user_1',
      publicOrigin: 'https://shippie.app',
    });
    expect(result.ok).toBe(true);
  });
});

describe('sealedLoaderCsp', () => {
  it('is the outer loader policy: self-fetch allowed, blob renders, no default-src', () => {
    const csp = sealedLoaderCsp();
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('img-src blob: data:');
    expect(csp).toContain('media-src blob:');
    expect(csp).toContain('frame-src blob:');
    expect(csp).toContain("base-uri 'none'");
  });
});
