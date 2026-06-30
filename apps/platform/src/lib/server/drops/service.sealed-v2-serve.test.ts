import { describe, expect, it } from 'vitest';
import { serveDrop } from './service';

const ENVELOPE = JSON.stringify({ v: 2, sealId: 'seal-1', iv: 'aXY', ct: 'Y2lwaGVy' });

/** A fake D1 returning a v2 sealed drop row from loadDropState's JOIN query. */
function fakeDb(row: Record<string, unknown>) {
  return {
    prepare(sql: string) {
      return {
        bind() {
          return {
            first: async () => (sql.startsWith('SELECT') ? row : null),
            run: async () => ({}),
          };
        },
      };
    },
  } as never;
}

function v2Row() {
  return {
    id: 'drp-abc123def456',
    privacy: 'sealed',
    state: 'live',
    active_version_id: 'drp-abc123def456_v1',
    entry_path: 'sealed.json',
    expires_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
    suspension_reason: null,
    storage_prefix: 'drops/drp-abc123def456/v1',
    seal_version: 2,
    format_group: 'Images',
    mime: 'image/png',
    title: 'My photo',
  };
}

function fakeR2(envelope: string) {
  return {
    get: async () => ({
      body: new Response(envelope).body,
      size: envelope.length,
      httpMetadata: { contentType: 'application/json' },
    }),
  } as never;
}

describe('serveDrop v2 (sealed-from-Shippie)', () => {
  it('serves the loader shell at the viewer root with the outer loader CSP + metadata-only OG', async () => {
    const res = await serveDrop({
      db: fakeDb(v2Row()),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/'),
    });

    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('frame-src blob:');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const html = await res.text();
    expect(html).toContain('__ciphertext');
    expect(html).toContain('data-shippie-sealed-drop="v2"');
    expect(html).toContain('Copy link');
    expect(html).toContain('Share');
    expect(html).toContain('Download');
    expect(html).toContain('viewerShell(fileKind(mime, group), name, mime, blob');
    expect(html).toContain('renderHtml(bytes, blob, name, mime, group)');
    // Metadata-only OG: a lock + format group + no plaintext/content.
    expect(html).toMatch(/🔒 A Drop/);
    expect(html).toContain('Images');
    // The envelope ciphertext is NOT inlined into the shell.
    expect(html).not.toContain('Y2lwaGVy');
  });

  it('still serves the loader shell at the internal sealed.json path for old links', async () => {
    const res = await serveDrop({
      db: fakeDb(v2Row()),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('data-shippie-sealed-drop="v2"');
  });

  it('returns the stored envelope JSON for the __ciphertext sub-path', async () => {
    const res = await serveDrop({
      db: fakeDb(v2Row()),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/__ciphertext'),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await res.text();
    expect(JSON.parse(body)).toMatchObject({ v: 2, sealId: 'seal-1' });
  });

  it('?raw=1 on a v2 entry returns the stored sealed.json envelope (opaque ciphertext), NOT plaintext', async () => {
    const res = await serveDrop({
      db: fakeDb(v2Row()),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json?raw=1'),
    });

    expect(res.status).toBe(200);
    // The server has no key: ?raw=1 streams the opaque envelope object verbatim.
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await res.text();
    const env = JSON.parse(body);
    // It is the stored envelope { v, sealId, iv, ct } — opaque ciphertext only.
    expect(env).toMatchObject({ v: 2, sealId: 'seal-1', iv: 'aXY', ct: 'Y2lwaGVy' });
    // It is NOT the loader shell, and NOT any decrypted/plaintext content.
    expect(body).not.toContain('data-shippie-sealed-drop="v2"');
    expect(body).not.toContain('__ciphertext');
  });

  it('resolves __ciphertext on the bare-root subdomain share shape too', async () => {
    const res = await serveDrop({
      db: fakeDb(v2Row()),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/__ciphertext'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('keeps legacy v1/plaintext shareable drops out of the sealed loader while using the viewer', async () => {
    const row = { ...v2Row(), privacy: 'shareable', seal_version: 1, format_group: null, mime: null, entry_path: 'index.html' };
    const res = await serveDrop({
      db: fakeDb(row),
      r2: {
        get: async () => ({
          body: new Response('<!doctype html><title>plain</title>').body,
          httpMetadata: { contentType: 'text/html; charset=utf-8' },
        }),
      } as never,
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Shippie');
    expect(html).toContain('<iframe');
    expect(html).toContain('raw=1');
    expect(html).not.toContain('<title>plain</title>');
    // No sealed loader for a legacy shareable drop.
    expect(html).not.toContain('data-shippie-sealed-drop="v2"');
  });

  it('surfaces a Reply link to /f/<id> for a feedback-collecting v2 drop (+ escaped prompt)', async () => {
    const row = {
      ...v2Row(),
      collection_id: 'col-1',
      kind: 'feedback',
      prompt: 'What did you <think>?',
    };
    const res = await serveDrop({
      db: fakeDb(row),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    // The Reply LINK points at the apex /f/<id> page.
    expect(html).toContain('https://shippie.app/f/drp-abc123def456');
    expect(html).toContain('Reply →');
    // The creator prompt is shown, ESCAPED (no raw angle brackets), no "They asked:" prefix.
    expect(html).toContain('What did you &lt;think&gt;?');
    expect(html).not.toContain('What did you <think>?');
    // Invariants still hold: no plaintext / no #key / ciphertext fetch intact.
    expect(html).toContain('__ciphertext');
    expect(html).not.toContain('Y2lwaGVy');
    expect(html).not.toContain('#key');
  });

  it('does NOT surface a Reply link for a non-collecting v2 drop', async () => {
    const res = await serveDrop({
      db: fakeDb({ ...v2Row(), collection_id: null, kind: null, prompt: null }),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('/f/drp-abc123def456');
  });

  it('does NOT surface the feedback Reply link for a BOARD-collecting v2 drop', async () => {
    const res = await serveDrop({
      db: fakeDb({ ...v2Row(), collection_id: 'col-2', kind: 'board', prompt: 'Pin yours' }),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('/f/drp-abc123def456');
  });

  it('surfaces the Reply link with no prompt line when the collection prompt is null', async () => {
    const res = await serveDrop({
      db: fakeDb({ ...v2Row(), collection_id: 'col-3', kind: 'feedback', prompt: null }),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('https://shippie.app/f/drp-abc123def456');
    expect(html).toContain('Reply →');
    expect(html).not.toContain('reply-prompt');
  });

  it('serves the collection reply_cta into the sealed loader', async () => {
    const row = {
      ...v2Row(),
      collection_id: 'col-4',
      kind: 'feedback',
      prompt: 'Did you get your invite?',
      reply_cta: 'RSVP →',
    };
    const res = await serveDrop({
      db: fakeDb(row),
      r2: fakeR2(ENVELOPE),
      id: 'drp-abc123def456',
      request: new Request('https://drops.shippie.app/drp-abc123def456/sealed.json'),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    // The custom CTA label replaces the default.
    expect(html).toContain('RSVP →');
    expect(html).not.toContain('💬');
    // The reply link is still present.
    expect(html).toContain('https://shippie.app/f/drp-abc123def456');
  });
});
