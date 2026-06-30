/**
 * Task 3.1 / 7.2 — feedback CTA footer on the branded artefact viewer.
 *
 * When a served Drop is bound to a feedback collection, the Shippie-owned VIEWER
 * wrapper (image/audio/markdown/html/svg/fallback) gets a small on-brand CTA linking
 * to the standalone /f/<id> feedback page (which does all the sealing). It is a
 * plain link — NO inline crypto, NO public key in the artefact, NO CSP change.
 *
 * Exclusions:
 *   - Sealed drops: the sealed loader HTML contains the ZK decryption engine —
 *     injecting any content would break the zero-knowledge guarantee.
 */
import { describe, expect, it } from 'vitest';
import { serveDrop } from './service';

const DROP_ID = 'drp-abc123def456';

/**
 * Fake D1 whose `.first()` answers BOTH the state-load query and the
 * collection-kind query from the same row. `collectionRow` controls what the
 * collection-kind JOIN returns; when null the drop is non-collecting.
 */
function liveDb(
  entryPath: string,
  collection: { collection_id: string; kind: string; title?: string } | null,
  opts: { privacy?: 'shareable' | 'sealed' } = {},
) {
  const stateRow = {
    id: DROP_ID,
    privacy: opts.privacy ?? 'shareable',
    state: 'live',
    active_version_id: `${DROP_ID}_v1`,
    entry_path: entryPath,
    expires_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
    suspension_reason: null,
    storage_prefix: `drops/${DROP_ID}/v1`,
  };
  return {
    prepare(sql: string) {
      return {
        bind() {
          return {
            first: async () => {
              // The collection-kind query JOINs collections + selects `kind`.
              if (/collections/i.test(sql) || /\bkind\b/i.test(sql)) {
                return collection
                  ? { collection_id: collection.collection_id, kind: collection.kind, title: collection.title ?? 'How was it?' }
                  : { collection_id: null, kind: null, title: stateRow ? entryPath : null };
              }
              return stateRow;
            },
            run: async () => ({}),
          };
        },
      };
    },
  } as never;
}

function r2For(contentType: string, body = 'BYTES') {
  return {
    get: async () => ({ body: new Response(body).body, httpMetadata: { contentType }, size: body.length }),
  } as never;
}

describe('feedback CTA footer on branded viewers', () => {
  it('appends a /f/<id> CTA to the branded viewer for a feedback-collecting drop', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png', { collection_id: 'col-1', kind: 'feedback', title: 'Tell me what you think' }),
      r2: r2For('image/png'),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain(`https://shippie.app/f/${DROP_ID}`);
    expect(html).toContain('Tell me what you think');
    // Still the branded viewer (references the asset by URL, not base64).
    expect(html).toContain('raw=1');
    // No inline crypto / no pubkey leaked into the artefact.
    expect(html).not.toContain('collector_public_key');
  });

  it('does NOT add a footer to a plain (non-collecting) branded viewer', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png', null),
      r2: r2For('image/png'),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    const html = await res.text();
    expect(html).not.toContain(`/f/${DROP_ID}`);
  });

  it('does NOT add a footer to a board-collecting drop (feedback only)', async () => {
    const res = await serveDrop({
      db: liveDb('photo.png', { collection_id: 'col-1', kind: 'board' }),
      r2: r2For('image/png'),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    const html = await res.text();
    expect(html).not.toContain(`/f/${DROP_ID}`);
  });

  it('adds the CTA to a sandboxed HTML preview without inlining the artefact', async () => {
    const res = await serveDrop({
      db: liveDb('index.html', { collection_id: 'col-1', kind: 'feedback' }),
      r2: r2For('text/html; charset=utf-8', '<!doctype html><h1>Mine</h1>'),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    const html = await res.text();
    expect(html).toContain(`https://shippie.app/f/${DROP_ID}`);
    expect(html).toContain('<iframe');
    expect(html).toContain('sandbox=""');
    expect(html).toContain('raw=1');
    expect(html).not.toContain('<h1>Mine</h1>');
  });

  it('appends a /f/<id> CTA to the branded viewer for an SVG drop with a feedback collection', async () => {
    const res = await serveDrop({
      db: liveDb('graphic.svg', { collection_id: 'col-2', kind: 'feedback', title: 'What do you think of this?' }),
      r2: r2For('image/svg+xml; charset=utf-8', '<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain(`https://shippie.app/f/${DROP_ID}`);
    expect(html).toContain('What do you think of this?');
    // The SVG is displayed via <img> — never inlined; raw SVG bytes come via ?raw=1.
    expect(html).toContain('raw=1');
    expect(html).not.toContain('collector_public_key');
  });

  it('does NOT add a footer to a sealed drop (ZK loader must not be modified)', async () => {
    const sealedHtml = '<!doctype html><title>Sealed</title><span data-shippie-sealed-drop="v1"></span><script id="sealed-payload">abc</script><iframe sandbox=""></iframe>';
    const res = await serveDrop({
      db: liveDb('index.html', { collection_id: 'col-3', kind: 'feedback' }, { privacy: 'sealed' }),
      r2: r2For('text/html; charset=utf-8', sealedHtml),
      id: DROP_ID,
      request: new Request(`https://${DROP_ID}.drops.shippie.app/`),
    });
    // Sealed drops with HTML entry are served as-is regardless of collection.
    // The loadDropState returns privacy='sealed' from the DB row, so the
    // branded viewer branch is skipped and the ZK loader contract remains intact.
    const html = await res.text();
    expect(html).toBe(sealedHtml);
    expect(html).not.toContain(`/f/${DROP_ID}`);
  });
});
