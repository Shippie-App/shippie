/**
 * Tests for POST /api/cards — the single create-artefact entry point.
 *
 * The route imports `RequestHandler` from `./$types` (a SvelteKit-generated
 * barrel). In tests we call `POST` directly with a fake event object.
 */
import { describe, expect, it, vi } from 'vitest';

// Stub the heavy collaborators so the route test exercises the route's own
// auth + parse + response wiring, not createArtefact's internals (covered in
// create-artefact.test.ts).
vi.mock('$server/cards/create-artefact', () => ({
  createArtefact: vi.fn(async (input: { ownerUserId: string }) => ({
    ok: true,
    status: 201,
    inviteUrl: 'https://drops.shippie.app/drp-abc123def456/index.html',
    hostDashboardUrl: 'https://drops.shippie.app/drp-abc123def456/index.html#collection=col-aaaaaaaaaaaa&read=x',
    readerLinks: [{ name: 'host', fingerprint: 'abcdef0123456789' }],
    collectionId: 'col-aaaaaaaaaaaa',
    dropId: 'drp-abc123def456',
    keyFingerprint: 'abcdef0123456789',
    _owner: input.ownerUserId,
  })),
}));

import { POST } from './+server';
import { createArtefact } from '$server/cards/create-artefact';

const env = { DB: {}, APPS: {}, CACHE: {}, PUBLIC_ORIGIN: 'https://shippie.app' };

function eventWith(opts: {
  user?: { id: string } | null;
  authorization?: string | null;
  body?: unknown;
  raw?: string;
}): Parameters<typeof POST>[0] {
  const init: RequestInit = {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(opts.authorization ? { authorization: opts.authorization } : {}),
    },
    body: opts.raw ?? JSON.stringify(opts.body ?? {}),
  };
  return {
    locals: { user: opts.user ?? null },
    platform: { env },
    request: new Request('https://shippie.app/api/cards', init),
    url: new URL('https://shippie.app/api/cards'),
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/cards', () => {
  it('401s without any auth', async () => {
    const res = await POST(eventWith({ user: null, body: { templateSlug: 'x', fields: {} }}));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'unauthorized' });
  });

  it('201s for a session-authed owner and forwards the owner id', async () => {
    const res = await POST(
      eventWith({
        user: { id: 'session-user' },
        body: { templateSlug: 'wedding-rsvp', fields: { title: 'Our Day' }, readers: [{ name: 'host', public_key: 'K' }] },
      }),
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({
      success: true,
      invite_url: expect.stringContaining('drops.shippie.app'),
      host_dashboard_url: expect.stringContaining('#collection='),
      collection_id: 'col-aaaaaaaaaaaa',
      drop_id: 'drp-abc123def456',
      reader_links: [{ name: 'host', fingerprint: 'abcdef0123456789' }],
    });

    // Owner forwarded; snake_case public_key parsed into publicKey.
    expect(createArtefact).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerUserId: 'session-user',
        templateSlug: 'wedding-rsvp',
        fields: { title: 'Our Day' },
        readers: [{ name: 'host', publicKey: 'K' }],
      }),
    );
  });

  it('400s on missing templateSlug', async () => {
    const res = await POST(eventWith({ user: { id: 'u' }, body: { fields: {} } }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });

  it('400s on invalid JSON', async () => {
    const res = await POST(eventWith({ user: { id: 'u' }, raw: '{not json' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_json' });
  });
});
