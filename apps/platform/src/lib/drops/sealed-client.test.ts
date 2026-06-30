import { describe, expect, it } from 'vitest';
import {
  appendSealedDropKey,
  buildSealedDropPayload,
  decryptSealedPayload,
  decryptDropBytesV2,
  encryptSealedContent,
  sealDropBytes,
  sealedUniversalLoaderHtml,
  SEALED_PAYLOAD_VERSION,
  type SealedPayloadData,
} from './sealed-client';

/** Pull the embedded payload JSON out of a generated loader. */
function payloadFromLoader(loaderHtml: string): SealedPayloadData {
  const match = loaderHtml.match(
    /<script id="sealed-payload" type="application\/json">([^<]+)<\/script>/,
  );
  if (!match) throw new Error('no sealed-payload script in loader');
  return JSON.parse(match[1]) as SealedPayloadData;
}

describe('sealed Drop client helpers', () => {
  it('encrypts content into a loader without uploading plaintext', async () => {
    const payload = await buildSealedDropPayload({
      title: 'Private Plan',
      kind: 'html',
      content: '<!doctype html><main>private plaintext marker</main>',
    });

    expect(payload.key).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload.loaderHtml).toContain('data-shippie-sealed-drop="v1"');
    expect(payload.loaderHtml).toContain('id="sealed-payload"');
    expect(payload.loaderHtml).toContain("connect-src 'none'");
    expect(payload.loaderHtml).toContain("form-action 'none'");
    expect(payload.loaderHtml).toContain("sandbox', ''");
    expect(payload.loaderHtml).toContain("script-src 'none'");
    expect(payload.loaderHtml).not.toContain('private plaintext marker');
  });

  it('keeps the sealed key in the URL fragment only', () => {
    expect(appendSealedDropKey('https://drops.shippie.app/drp-abc123def456/index.html', 'secret-key')).toBe(
      'https://drops.shippie.app/drp-abc123def456/index.html#key=secret-key',
    );
    expect(appendSealedDropKey('https://drops.shippie.app/drp-abc123def456/index.html#key=old', 'new key')).toBe(
      'https://drops.shippie.app/drp-abc123def456/index.html#key=new%20key',
    );
  });

  it('embeds a versioned, seal-bound payload in the loader', async () => {
    const payload = await buildSealedDropPayload({
      title: 'Bound',
      kind: 'html',
      content: '<main>bound content</main>',
    });
    const data = payloadFromLoader(payload.loaderHtml);
    expect(data.v).toBe(SEALED_PAYLOAD_VERSION);
    expect(data.sealId).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(payload.loaderHtml).toContain(data.sealId);
    // the inline loader derives AAD from the embedded sealId
    expect(payload.loaderHtml).toContain('shippie-sealed-drop:v');
    expect(payload.loaderHtml).toContain('additionalData');
  });

  it('round-trips content with the fragment key', async () => {
    const built = await buildSealedDropPayload({
      title: 'Round trip',
      kind: 'html',
      content: '<main>secret recovered</main>',
    });
    const data = payloadFromLoader(built.loaderHtml);
    const decrypted = await decryptSealedPayload({ key: built.key, payload: data });
    expect(decrypted.kind).toBe('html');
    expect(decrypted.content).toBe('<main>secret recovered</main>');
  });

  it('fails to decrypt with the wrong key', async () => {
    const built = await buildSealedDropPayload({ title: 'x', kind: 'html', content: '<main>x</main>' });
    const data = payloadFromLoader(built.loaderHtml);
    // a different, valid 32-byte key
    const wrong = await buildSealedDropPayload({ title: 'y', kind: 'html', content: '<main>y</main>' });
    await expect(decryptSealedPayload({ key: wrong.key, payload: data })).rejects.toThrow();
  });

  it('fails to decrypt tampered ciphertext (GCM auth)', async () => {
    const built = await buildSealedDropPayload({ title: 'x', kind: 'html', content: '<main>x</main>' });
    const data = payloadFromLoader(built.loaderHtml);
    // flip the first character of the ciphertext into a different base64url char
    const first = data.ciphertext[0];
    const swapped = first === 'A' ? 'B' : 'A';
    const tampered: SealedPayloadData = { ...data, ciphertext: swapped + data.ciphertext.slice(1) };
    await expect(decryptSealedPayload({ key: built.key, payload: tampered })).rejects.toThrow();
  });

  it('rejects a ciphertext transplanted under a different sealId (AAD binding)', async () => {
    const built = await buildSealedDropPayload({ title: 'x', kind: 'html', content: '<main>x</main>' });
    const data = payloadFromLoader(built.loaderHtml);
    // attacker keeps the real key + ciphertext but swaps the sealId — AAD no longer matches
    const transplanted: SealedPayloadData = { ...data, sealId: 'AAAAAAAAAAAAAAAAAAAAAA' };
    await expect(decryptSealedPayload({ key: built.key, payload: transplanted })).rejects.toThrow();
  });

  it('encrypts distinct IVs per call', async () => {
    const keyBytes = new Uint8Array(32).fill(7);
    const a = await encryptSealedContent({ title: '', kind: 'html', content: 'a' }, keyBytes, 'seal-one');
    const b = await encryptSealedContent({ title: '', kind: 'html', content: 'a' }, keyBytes, 'seal-one');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
});

describe('sealDropBytes v2 (any format)', () => {
  it('round-trips binary bytes; ciphertext reveals nothing', async () => {
    const bytes = new Uint8Array([0xff, 0x00, 0x42, 0x99, 0x01]);
    const sealed = await sealDropBytes(bytes, 'application/pdf', 'a.pdf');
    expect(sealed.meta.mime).toBe('application/pdf');
    expect(sealed.meta.name).toBe('a.pdf');
    expect(sealed.meta.size).toBe(5);
    expect(sealed.meta.sealId).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(sealed.meta.formatGroup).toBe('Documents');
    // ciphertext is base64url, not the raw bytes
    expect(sealed.ciphertext).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed.iv).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed.key).toMatch(/^[A-Za-z0-9_-]+$/);
    const out = await decryptDropBytesV2({
      key: sealed.key,
      sealId: sealed.meta.sealId,
      iv: sealed.iv,
      ciphertext: sealed.ciphertext,
    });
    expect([...out]).toEqual([...bytes]);
  });

  it('round-trips an image and audio family', async () => {
    const png = await sealDropBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png', 'x.png');
    expect(png.meta.formatGroup).toBe('Images');
    const pngOut = await decryptDropBytesV2({ key: png.key, sealId: png.meta.sealId, iv: png.iv, ciphertext: png.ciphertext });
    expect([...pngOut]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const mp3 = await sealDropBytes(new Uint8Array([1, 2, 3, 4]), 'audio/mpeg', 'tune.mp3');
    expect(mp3.meta.formatGroup).toBe('Audio & video');
    const mp3Out = await decryptDropBytesV2({ key: mp3.key, sealId: mp3.meta.sealId, iv: mp3.iv, ciphertext: mp3.ciphertext });
    expect([...mp3Out]).toEqual([1, 2, 3, 4]);
  });

  it('uses a fresh key + sealId per seal', async () => {
    const a = await sealDropBytes(new Uint8Array([1]), 'text/plain', 'a.txt');
    const b = await sealDropBytes(new Uint8Array([1]), 'text/plain', 'a.txt');
    expect(a.key).not.toBe(b.key);
    expect(a.meta.sealId).not.toBe(b.meta.sealId);
    expect(a.iv).not.toBe(b.iv);
  });

  it('wrong key fails closed', async () => {
    const sealed = await sealDropBytes(new Uint8Array([1, 2, 3]), 'image/png', 'x.png');
    await expect(
      decryptDropBytesV2({ key: 'AAAA', sealId: sealed.meta.sealId, iv: sealed.iv, ciphertext: sealed.ciphertext }),
    ).rejects.toThrow();
  });

  it('rejects a ciphertext transplanted under a different sealId (AAD binding)', async () => {
    const sealed = await sealDropBytes(new Uint8Array([1, 2, 3]), 'image/png', 'x.png');
    await expect(
      decryptDropBytesV2({ key: sealed.key, sealId: 'AAAAAAAAAAAAAAAAAAAAAA', iv: sealed.iv, ciphertext: sealed.ciphertext }),
    ).rejects.toThrow();
  });

  it('a lying seal_version=2 envelope carrying plaintext (not real ciphertext) fails closed', async () => {
    // No-scan-bypass property: an attacker cannot smuggle readable bytes through
    // the sealed path by setting seal_version=2 and stuffing the plaintext into
    // `ct`. The fragment key + AES-GCM auth tag are the only thing that yields
    // bytes; a `ct` that is merely base64(plaintext) is not valid ciphertext for
    // the key, so decrypt THROWS and the loader renders its inert error — the
    // server (which holds only this envelope) can never produce readable content.
    const fragment = await sealDropBytes(new Uint8Array([9, 9, 9]), 'text/html', 'evil.html');
    const plaintext = '<script>alert(1)</script>readable-marker';
    const lyingCt = Buffer.from(plaintext, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    await expect(
      decryptDropBytesV2({
        key: fragment.key,
        sealId: fragment.meta.sealId,
        iv: fragment.iv,
        ciphertext: lyingCt,
      }),
    ).rejects.toThrow();
  });
});

describe('sealedUniversalLoaderHtml', () => {
  const base = {
    id: 'drp-test123456',
    name: 'artefact.pdf',
    title: 'A sealed thing',
    expiresAt: '2026-12-31T00:00:00.000Z',
  };

  it('fetches __ciphertext same-origin and never inlines plaintext', () => {
    const html = sealedUniversalLoaderHtml({ ...base, mime: 'application/pdf', formatGroup: 'Documents' });
    expect(html).toContain('function ciphertextHref()');
    expect(html).toContain('fetch(ciphertextHref()');
    expect(html).toContain("location.hash");
    expect(html).toContain('decrypt');
    // metadata is present but no secret key / no decoded content
    expect(html).toContain('A sealed thing');
    expect(html).not.toContain('#key=');
  });

  it('branches by format family', () => {
    const html = sealedUniversalLoaderHtml({ ...base, mime: 'application/pdf', formatGroup: 'Documents' });
    // every format branch is present in the single self-contained renderer
    expect(html).toContain("'Web pages'"); // html → sandboxed object-URL iframe
    expect(html).toContain("document.createElement('iframe')");
    expect(html).toContain('URL.createObjectURL(new Blob([wrapDoc(text, false)]');
    expect(html).toContain("sandbox', ''");
    expect(html).toContain("script-src 'none'");
    expect(html).toContain("connect-src 'none'"); // inner CSP for sandboxed iframe
    expect(html).toContain('Images');
    expect(html).toContain('Audio & video');
    expect(html).toContain('blob:'); // blob URLs for img/pdf/media
    expect(html).toMatch(/<pre|createElement\('pre'\)/); // text/data → escaped pre
    expect(html).toContain('Download'); // client-side download button
  });

  it('carries the mime + formatGroup it was given', () => {
    const html = sealedUniversalLoaderHtml({ ...base, mime: 'image/png', formatGroup: 'Images' });
    expect(html).toContain('image/png');
  });

  it('is self-contained — no module imports', () => {
    const html = sealedUniversalLoaderHtml({ ...base, mime: 'text/plain', formatGroup: 'Documents' });
    expect(html).not.toMatch(/\bimport\s/);
    expect(html).not.toMatch(/\brequire\s*\(/);
  });

  it('renders an emoji-free default reply CTA and a prefix-free prompt', () => {
    const html = sealedUniversalLoaderHtml({
      id: 'drp-abc123def456', mime: 'text/html', formatGroup: 'Web pages',
      name: 'invite', title: 'Invite', expiresAt: '',
      apexOrigin: 'https://shippie.app',
      collecting: { mode: 'feedback', prompt: 'Will you be joining us?' },
    });
    expect(html).toContain('Reply →');
    expect(html).not.toContain('💬');
    expect(html).not.toContain('They asked:');
    expect(html).toContain('Will you be joining us?');
    expect(html).toContain('/f/drp-abc123def456');
  });

  it('honours a custom reply CTA label', () => {
    const html = sealedUniversalLoaderHtml({
      id: 'drp-abc123def456', mime: 'text/html', formatGroup: 'Web pages',
      name: 'invite', title: 'Invite', expiresAt: '',
      apexOrigin: 'https://shippie.app',
      collecting: { mode: 'feedback', prompt: '', cta: 'RSVP →' },
    });
    expect(html).toContain('RSVP →');
    expect(html).not.toContain('reply-prompt'); // empty prompt → no preamble span
  });
});
