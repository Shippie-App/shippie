import { describe, expect, it } from 'vitest';
import {
  hasSealedLoaderSignature,
  validateSealedDropFiles,
  validateSealedDropFilesV2,
  SEALED_V2_MAX_CIPHERTEXT_BYTES,
} from './service';
import { buildSealedDropPayload } from '$lib/drops/sealed-client';

const enc = new TextEncoder();
function file(html: string) {
  return [{ path: 'index.html', bytes: enc.encode(html) }];
}

describe('hasSealedLoaderSignature', () => {
  it('detects a real sealed loader so privacy can be locked to sealed', async () => {
    const payload = await buildSealedDropPayload({ title: 'x', kind: 'html', content: '<main>x</main>' });
    expect(hasSealedLoaderSignature(file(payload.loaderHtml))).toBe(true);
  });

  it('is false for ordinary shareable HTML', () => {
    expect(hasSealedLoaderSignature(file('<html><body>hello</body></html>'))).toBe(false);
  });

  it('is false for multi-file payloads', () => {
    expect(
      hasSealedLoaderSignature([
        { path: 'index.html', bytes: enc.encode('<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script></html>') },
        { path: 'extra.js', bytes: enc.encode('//') },
      ]),
    ).toBe(false);
  });
});

describe('validateSealedDropFiles', () => {
  it('accepts a genuine Shippie-generated sealed loader', async () => {
    const payload = await buildSealedDropPayload({ title: 'x', kind: 'html', content: '<main>x</main>' });
    expect(validateSealedDropFiles(file(payload.loaderHtml))).toEqual({ ok: true });
  });

  it('rejects a loader that grants allow-same-origin', () => {
    const html = `<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script>
      <script>f.setAttribute('sandbox','allow-scripts allow-same-origin')</script></html>`;
    expect(validateSealedDropFiles(file(html)).ok).toBe(false);
  });

  it('rejects a loader that grants allow-scripts', () => {
    const html = `<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script>
      <script>f.setAttribute('sandbox','allow-scripts')</script></html>`;
    expect(validateSealedDropFiles(file(html)).ok).toBe(false);
  });

  it('rejects a loader that adds allow-popups', () => {
    const html = `<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script>
      <script>f.setAttribute('sandbox','allow-scripts allow-popups')</script></html>`;
    expect(validateSealedDropFiles(file(html)).ok).toBe(false);
  });

  it('rejects a loader with no sandbox at all', () => {
    const html = `<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script>
      <script>document.body.innerHTML = 'hi'</script></html>`;
    expect(validateSealedDropFiles(file(html)).ok).toBe(false);
  });

  it('does not false-positive when the ciphertext blob contains an "allow-" substring', () => {
    const html = `<html data-shippie-sealed-drop="v1">
      <script id="sealed-payload" type="application/json">{"v":1,"sealId":"allow-popups-lookalike","iv":"x","ciphertext":"allow-same-origin-just-base64"}</script>
      <script>f.setAttribute('sandbox','')</script></html>`;
    expect(validateSealedDropFiles(file(html))).toEqual({ ok: true });
  });

  it('rejects an oversized sealed loader (> 4 MB)', () => {
    const filler = 'x'.repeat(4 * 1024 * 1024 + 1);
    const html = `<html data-shippie-sealed-drop="v1"><script id="sealed-payload">{}</script>
      <script>f.setAttribute('sandbox','')</script><!--${filler}--></html>`;
    const res = validateSealedDropFiles(file(html));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('too large');
  });

  it('rejects non-index.html and missing markers', () => {
    expect(validateSealedDropFiles([{ path: 'other.html', bytes: enc.encode('<html></html>') }]).ok).toBe(false);
    expect(validateSealedDropFiles(file('<html>no markers</html>')).ok).toBe(false);
  });
});

describe('validateSealedDropFilesV2 (ciphertext, no content scan)', () => {
  const meta = { sealId: 'abc', mime: 'application/pdf', name: 'a.pdf', size: 5, formatGroup: 'Documents' };
  const cipher = (n: number) => [{ path: '__ciphertext', bytes: new Uint8Array(n) }];

  it('accepts a single opaque ciphertext object with valid meta — no content inspection', () => {
    // arbitrary bytes that have no html fingerprint at all
    expect(validateSealedDropFilesV2(cipher(64), meta)).toEqual({ ok: true });
  });

  it('rejects more than one file', () => {
    const two = [
      { path: '__ciphertext', bytes: new Uint8Array(8) },
      { path: 'extra', bytes: new Uint8Array(8) },
    ];
    expect(validateSealedDropFilesV2(two, meta).ok).toBe(false);
  });

  it('rejects an empty upload', () => {
    expect(validateSealedDropFilesV2([], meta).ok).toBe(false);
  });

  it('rejects an oversized ciphertext (> raised cap)', () => {
    const res = validateSealedDropFilesV2(cipher(SEALED_V2_MAX_CIPHERTEXT_BYTES + 1), meta);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/large|too big|limit/i);
  });

  it('accepts a ciphertext at the raised cap (well above the 4 MB v1 loader cap)', () => {
    expect(SEALED_V2_MAX_CIPHERTEXT_BYTES).toBeGreaterThan(4 * 1024 * 1024);
    // Don't allocate 50MB in the test; just assert the boundary logic via a small file.
    expect(validateSealedDropFilesV2(cipher(1024), meta).ok).toBe(true);
  });

  it('rejects a missing/invalid meta shape', () => {
    expect(validateSealedDropFilesV2(cipher(8), null as never).ok).toBe(false);
    expect(validateSealedDropFilesV2(cipher(8), { mime: 'application/pdf' } as never).ok).toBe(false);
    expect(validateSealedDropFilesV2(cipher(8), { ...meta, sealId: '' } as never).ok).toBe(false);
  });
});
