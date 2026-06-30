import { describe, expect, it, vi } from 'vitest';

import {
  submitDrop,
  isLiveSiteFile,
  buildDropBody,
  canSubmitDrop,
  humanFileSize,
  blockedDropFileMessage,
  dropErrorMessage,
} from './drop-submit';
import { ACCEPTED_EXTENSIONS, SHAREABLE_ACCEPT_ATTR } from './accepted-types';
import { decryptDropBytesV2 } from './sealed-client';

function okResponse(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

type FetchCall = [input: string, init: RequestInit];

function makeFetch(impl: () => Response) {
  return vi.fn((_input: string, _init?: RequestInit) => Promise.resolve(impl())) as unknown as
    & ((input: string, init?: RequestInit) => Promise<Response>)
    & { mock: { calls: FetchCall[] } };
}

describe('submitDrop — every Drop is sealed-from-Shippie (v2)', () => {
  it('seals an HTML text Drop: posts ciphertext + meta, never the plaintext, appends #key', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({ id: 'drp-aaaaaaaaaaaa', url: 'https://drops.shippie.app/drp-aaaaaaaaaaaa/', expires_at: 'soon' }),
    );

    const result = await submitDrop(
      { mode: 'html', text: '<h1>secret</h1>', ttlHours: 24, title: 'My page' },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/drops');
    expect(init.method).toBe('POST');
    expect(String((init.headers as Record<string, string>)['content-type'])).toContain('application/json');

    const sent = JSON.parse(String(init.body));
    expect(sent.seal_version).toBe(2);
    expect(sent.sealed.v).toBe(2);
    expect(typeof sent.sealed.ct).toBe('string');
    expect(sent.meta.formatGroup).toBe('Web pages');
    // The whole JSON body never contains the plaintext.
    expect(String(init.body)).not.toContain('<h1>secret</h1>');
    // The key is returned on the URL fragment and never in the POST body.
    expect(result.sealedKey).toBeTruthy();
    expect(result.url).toContain('#key=');
    expect(result.url).toBe('https://drops.shippie.app/drp-aaaaaaaaaaaa/#key=' + result.sealedKey);
    expect(result.url).not.toContain('sealed.json');
    expect(String(init.body)).not.toContain(result.sealedKey as string);

    // Round-trips back to the original bytes with the fragment key.
    const out = await decryptDropBytesV2({
      key: result.sealedKey as string,
      sealId: sent.sealed.sealId,
      iv: sent.sealed.iv,
      ciphertext: sent.sealed.ct,
    });
    expect(new TextDecoder().decode(out)).toBe('<h1>secret</h1>');
  });

  it('seals any file (a png) — formatGroup follows the file name', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({ id: 'drp-bbbbbbbbbbbb', url: 'https://drops.shippie.app/drp-bbbbbbbbbbbb/', expires_at: 'soon' }),
    );
    const png = new File([new Uint8Array([1, 2, 3, 4])], 'photo.png', { type: 'image/png' });

    const result = await submitDrop(
      { mode: 'file', file: png, ttlHours: 24 },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    expect(sent.meta.formatGroup).toBe('Images');
    expect(sent.meta.mime).toBe('image/png');
    expect(sent.meta.name).toBe('photo.png');
    expect(result.url).toContain('#key=');
    expect(result.url).not.toContain('sealed.json');
  });

  it('surfaces JSX as a web page type and seals it with a script MIME fallback', async () => {
    expect(ACCEPTED_EXTENSIONS).toContain('.jsx');
    expect(SHAREABLE_ACCEPT_ATTR.split(',')).toContain('.jsx');

    const fetchImpl = makeFetch(() =>
      okResponse({ id: 'drp-jsxjsxjsxjx', url: 'https://drops.shippie.app/drp-jsxjsxjsxjx/', expires_at: 'soon' }),
    );
    const jsx = new File(['export default function Card() { return <main />; }'], 'Card.jsx');

    await submitDrop(
      { mode: 'file', file: jsx, ttlHours: 24 },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    expect(sent.meta.formatGroup).toBe('Web pages');
    expect(sent.meta.mime).toBe('text/javascript');
    expect(sent.meta.name).toBe('Card.jsx');
  });

  it('blocks pre-seal when the content trips the client safety scan', async () => {
    const fetchImpl = makeFetch(() => okResponse({ id: 'x', url: 'x' }));
    await expect(
      submitDrop(
        { mode: 'html', text: '<script>gtag("config","x")</script>', ttlHours: 1 },
        { fetchImpl: fetchImpl as unknown as typeof fetch },
      ),
    ).rejects.toThrow();
    // It never reached the network.
    expect(fetchImpl.mock.calls).toHaveLength(0);
  });

  it('respond-enabled: forwards collect{} in the POST and echoes the binding result', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({
        id: 'drp-cccccccccccc',
        url: 'https://drops.shippie.app/drp-cccccccccccc/',
        expires_at: 'soon',
        collect: { collection_id: 'col-1', read_token: 'shpc_read', mode: 'feedback' },
      }),
    );

    const result = await submitDrop(
      {
        mode: 'html',
        text: '<h1>respond</h1>',
        ttlHours: 24,
        collect: { mode: 'feedback', publicKeyB64: 'PUB==', prompt: 'What do you think?' },
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    // The drop is still sealed-by-default (v2) AND carries the collect binding.
    expect(sent.seal_version).toBe(2);
    expect(sent.collect).toEqual({ mode: 'feedback', publicKeyB64: 'PUB==', prompt: 'What do you think?' });
    // The result surfaces the server's collect response for link building.
    expect(result.collect).toEqual({ collectionId: 'col-1', readToken: 'shpc_read', mode: 'feedback' });
    // The private key is NEVER in the POST body (only the public key is sent).
    expect(String(init.body)).not.toContain('PRIVATE');
  });

  it('respond + structured fields: forwards collect.fields in the POST body', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({
        id: 'drp-ffffffffffff',
        url: 'https://drops.shippie.app/drp-ffffffffffff/',
        expires_at: 'soon',
        collect: { collection_id: 'col-2', read_token: 'shpc_read', mode: 'feedback' },
      }),
    );

    const fields = [
      { id: 'name', label: 'Name', type: 'text' as const, required: true },
      { id: 'message', label: 'Message', type: 'longtext' as const },
    ];
    await submitDrop(
      {
        mode: 'html',
        text: '<h1>respond</h1>',
        ttlHours: 24,
        collect: { mode: 'feedback', publicKeyB64: 'PUB==', prompt: 'RSVP?', fields },
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    expect(sent.collect.fields).toEqual(fields);
    expect(sent.collect.prompt).toBe('RSVP?');
  });

  it('respond WITHOUT fields: collect block carries no fields key (plain reply box)', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({
        id: 'drp-eeeeeeeeeeee',
        url: 'https://drops.shippie.app/drp-eeeeeeeeeeee/',
        expires_at: 'soon',
        collect: { collection_id: 'col-3', read_token: 'shpc_read', mode: 'feedback' },
      }),
    );

    await submitDrop(
      {
        mode: 'html',
        text: '<h1>respond</h1>',
        ttlHours: 24,
        collect: { mode: 'feedback', publicKeyB64: 'PUB==' },
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    expect(sent.collect).toBeDefined();
    expect(sent.collect.fields).toBeUndefined();
  });

  it('non-respond drop does not bind a collection (no collect in body, no collect in result)', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({ id: 'drp-dddddddddddd', url: 'https://drops.shippie.app/drp-dddddddddddd/', expires_at: 'soon' }),
    );

    const result = await submitDrop(
      { mode: 'html', text: '<h1>solo</h1>', ttlHours: 24 },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    const sent = JSON.parse(String(init.body));
    expect(sent.collect).toBeUndefined();
    expect(result.collect).toBeUndefined();
  });

  it('throws the server reason on a non-ok response', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ reason: 'Drop too large.' }), { status: 413 }),
    );
    await expect(
      submitDrop(
        { mode: 'html', text: 'x', ttlHours: 1 },
        { fetchImpl: fetchImpl as unknown as typeof fetch },
      ),
    ).rejects.toThrow('Drop too large.');
  });

  it('publishes a ZIP as a Live Drop without sealing or appending a key', async () => {
    const fetchImpl = makeFetch(() =>
      okResponse({
        id: 'drp-liveeeeeeee',
        url: 'https://drops.shippie.app/drp-liveeeeeeee/',
        expires_at: 'soon',
        files: 3,
        total_bytes: 2048,
        drop_mode: 'live',
        entry_kind: 'live-site',
      }),
    );
    const zip = new File([new Uint8Array([1, 2, 3])], 'site.zip', { type: 'application/zip' });

    const result = await submitDrop(
      { mode: 'file', file: zip, ttlHours: 24, title: 'Launch' },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    const sent = init.body as FormData;
    expect(sent.get('drop_mode')).toBe('live');
    expect(sent.get('privacy')).toBe('shareable');
    expect(sent.get('zip')).toBeInstanceOf(File);
    expect(result.privacy).toBe('shareable');
    expect(result.dropMode).toBe('live');
    expect(result.entryKind).toBe('live-site');
    expect(result.url).toBe('https://drops.shippie.app/drp-liveeeeeeee/');
    expect(result.url).not.toContain('#key=');
    expect(result.sealedKey).toBeUndefined();
  });
});

describe('isLiveSiteFile', () => {
  it('recognises ZIPs as site-shaped upload candidates', () => {
    expect(isLiveSiteFile(new File(['x'], 'site.zip'))).toBe(true);
    expect(isLiveSiteFile(new File(['x'], 'photo.png'))).toBe(false);
    expect(isLiveSiteFile(null)).toBe(false);
  });
});

describe('buildDropBody — replyCta is forwarded in the collect block', () => {
  it('includes replyCta in the submitted collect block', async () => {
    const { body } = await buildDropBody({
      mode: 'html', text: '<p>hi</p>', ttlHours: 168,
      collect: { mode: 'feedback', publicKeyB64: 'AAAA', replyCta: 'RSVP →' },
    } as any);
    expect(JSON.parse(body).collect.replyCta).toBe('RSVP →');
  });
});

describe('buildDropBody — the shared update/new-version path (used by /you)', () => {
  // /you's update (new version) handler posts buildDropBody()'s body to
  // POST /api/drops/[id]/versions. It MUST seal client-side (seal_version:2) and
  // never carry the plaintext — same contract as create. The raw key is returned
  // separately (appended to the URL fragment), never inside the body.
  it('produces a seal_version:2 ciphertext body with no plaintext and a separate key', async () => {
    const { body, sealedKey } = await buildDropBody({
      mode: 'html',
      text: '<h1>v2 secret</h1>',
      title: 'My drop',
      ttlHours: 24,
      source: 'web',
    });
    const sent = JSON.parse(body);
    expect(sent.seal_version).toBe(2);
    expect(sent.sealed.v).toBe(2);
    expect(typeof sent.sealed.ct).toBe('string');
    expect(sent.ttl_hours).toBe(24);
    // The plaintext is never in the posted body.
    expect(body).not.toContain('<h1>v2 secret</h1>');
    // The key rides the URL fragment, never the body.
    expect(sealedKey).toBeTruthy();
    expect(body).not.toContain(sealedKey);
  });

  it('seals a file update too (formatGroup follows the file)', async () => {
    const png = new File([new Uint8Array([9, 8, 7])], 'shot.png', { type: 'image/png' });
    const { body } = await buildDropBody({ mode: 'file', file: png, ttlHours: 24, source: 'web' });
    const sent = JSON.parse(body);
    expect(sent.seal_version).toBe(2);
    expect(sent.meta.mime).toBe('image/png');
  });
});

describe('canSubmitDrop', () => {
  it('requires text for html/svg modes', () => {
    expect(canSubmitDrop({ mode: 'html', text: '' })).toBe(false);
    expect(canSubmitDrop({ mode: 'html', text: 'x' })).toBe(true);
  });

  it('accepts any non-blocked file (everything seals now)', () => {
    const png = new File(['x'], 'a.png');
    const html = new File(['<x>'], 'a.html');
    expect(canSubmitDrop({ mode: 'file', file: png })).toBe(true);
    expect(canSubmitDrop({ mode: 'file', file: html })).toBe(true);
    expect(canSubmitDrop({ mode: 'file', file: null })).toBe(false);
  });
});

describe('humanFileSize', () => {
  it('formats bytes, KB, MB, GB in plain words', () => {
    expect(humanFileSize(0)).toBe('0 B');
    expect(humanFileSize(1536)).toBe('1.5 KB');
    expect(humanFileSize(1.4 * 1024 * 1024)).toBe('1.4 MB');
    expect(humanFileSize(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
  });
});

describe('blockedDropFileMessage', () => {
  it('is a friendly, non-technical sentence with a suggestion', () => {
    const msg = blockedDropFileMessage();
    expect(msg).toContain("can't host apps or installers");
    expect(msg.toLowerCase()).toContain('try');
  });
});

describe('dropErrorMessage friendliness', () => {
  it('turns a rate-limit code into human words with a wait time', () => {
    const msg = dropErrorMessage({ error: 'rate_limited', retry_after_ms: 120_000 }, new Response(null, { status: 429 }));
    expect(msg).toContain('try again in');
    expect(msg).not.toContain('rate_limited');
  });

  it('prefers the server reason when present', () => {
    const msg = dropErrorMessage({ reason: 'Drop too large.' }, new Response(null, { status: 413 }));
    expect(msg).toBe('Drop too large.');
  });

  it('turns delete/auth codes into product copy', () => {
    expect(dropErrorMessage({ error: 'delete_failed' }, new Response(null, { status: 500 }))).toBe(
      'Delete did not finish. Try again in a moment.',
    );
    expect(dropErrorMessage({ error: 'forbidden' }, new Response(null, { status: 403 }))).toBe(
      'You do not have permission to change this shipped item.',
    );
    expect(dropErrorMessage({ error: 'drop_not_found' }, new Response(null, { status: 404 }))).toBe(
      'That shipped item is no longer available.',
    );
  });
});
