import { describe, expect, it, vi } from 'vitest';
import { POST } from './+server';

type Inserted = {
  id: string;
  document_uri: string | null;
  blocked_uri: string | null;
  violated_directive: string | null;
  drop_id: string | null;
  reporter_ip_hash: string | null;
};

/**
 * Fake D1 that counts existing rows for the rate-limit pre-check and records
 * INSERTs. `seedCount` simulates rows already stored for this reporter in the
 * trailing minute.
 */
function fakeDb(seedCount = 0) {
  const inserts: Inserted[] = [];
  const db = {
    prepare(sql: string) {
      const stmt = {
        _binds: [] as unknown[],
        bind(...b: unknown[]) {
          this._binds = b;
          return this;
        },
        first<T>() {
          // rate-limit count query
          return Promise.resolve({ c: seedCount } as T);
        },
        run() {
          if (/INSERT INTO csp_reports/.test(sql)) {
            const [id, document_uri, blocked_uri, violated_directive, drop_id, reporter_ip_hash] = this._binds as string[];
            inserts.push({ id, document_uri, blocked_uri, violated_directive, drop_id, reporter_ip_hash });
          }
          return Promise.resolve({});
        },
      };
      return stmt;
    },
  };
  return { db, inserts };
}

function call(body: string, opts: { db?: unknown; contentType?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': opts.contentType ?? 'application/csp-report' };
  if (opts.ip) headers['cf-connecting-ip'] = opts.ip;
  const request = new Request('https://shippie.app/api/csp-report', { method: 'POST', headers, body });
  const platform = opts.db ? { env: { DB: opts.db } } : undefined;
  return POST({ request, platform } as never);
}

const legacy = (doc: string) =>
  JSON.stringify({
    'csp-report': {
      'blocked-uri': 'https://evil.example/steal',
      'violated-directive': 'connect-src',
      'document-uri': doc,
    },
  });

describe('CSP report sink', () => {
  it('accepts a legacy csp-report and returns 204', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await call(legacy('https://drp-abc123def456.drops.shippie.app/'));
    expect(res.status).toBe(204);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('accepts a Reporting API array and returns 204', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await call(
      JSON.stringify([
        { type: 'csp-violation', body: { blockedURL: 'https://evil.example', effectiveDirective: 'connect-src' } },
      ]),
      { contentType: 'application/reports+json' },
    );
    expect(res.status).toBe(204);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('never fails on malformed or oversized bodies', async () => {
    expect((await call('not json')).status).toBe(204);
    expect((await call('x'.repeat(20_000))).status).toBe(204);
    expect((await call('')).status).toBe(204);
  });

  it('persists a row and parses the drop id from document_uri', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db, inserts } = fakeDb();
    const res = await call(legacy('https://drp-abc123def456.drops.shippie.app/page'), { db, ip: '203.0.113.5' });
    expect(res.status).toBe(204);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].drop_id).toBe('drp-abc123def456');
    expect(inserts[0].violated_directive).toBe('connect-src');
    expect(inserts[0].reporter_ip_hash).toBeTruthy();
    // ip is hashed, not stored raw
    expect(inserts[0].reporter_ip_hash).not.toContain('203.0.113.5');
    warn.mockRestore();
  });

  it('caps stored field lengths at 512', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db, inserts } = fakeDb();
    const longBlocked = 'https://evil.example/' + 'a'.repeat(2000);
    await call(
      JSON.stringify({
        'csp-report': { 'blocked-uri': longBlocked, 'violated-directive': 'connect-src', 'document-uri': 'https://x/' },
      }),
      { db, ip: '203.0.113.6' },
    );
    expect(inserts[0].blocked_uri!.length).toBeLessThanOrEqual(512);
    warn.mockRestore();
  });

  it('skips the INSERT once the per-ip minute budget is exhausted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db, inserts } = fakeDb(20); // already at the 20/min cap
    const res = await call(legacy('https://drp-abc123def456.drops.shippie.app/'), { db, ip: '203.0.113.7' });
    expect(res.status).toBe(204);
    expect(inserts).toHaveLength(0);
    warn.mockRestore();
  });

  it('returns 204 even if persistence throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const throwingDb = {
      prepare() {
        return {
          bind() {
            return this;
          },
          first() {
            throw new Error('db down');
          },
        };
      },
    };
    const res = await call(legacy('https://drp-abc123def456.drops.shippie.app/'), { db: throwingDb, ip: '203.0.113.8' });
    expect(res.status).toBe(204);
    warn.mockRestore();
  });
});
