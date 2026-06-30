import { describeDropFile } from './describe-drop-file';

export type SealedDropKind = 'html' | 'svg';

export interface SealedDropPayloadInput {
  title: string;
  kind: SealedDropKind;
  content: string;
}

export interface SealedDropPayload {
  loaderHtml: string;
  key: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Bumped only on a breaking change to the sealed payload wire format. */
export const SEALED_PAYLOAD_VERSION = 1;

export interface SealedPayloadData {
  /** Wire-format version. */
  v: number;
  /** Client-generated 16-byte id (base64url) binding ciphertext to this seal via AAD. */
  sealId: string;
  /** 12-byte AES-GCM IV (base64url), unique per encryption. */
  iv: string;
  /** AES-256-GCM ciphertext (base64url). */
  ciphertext: string;
}

/**
 * Additional Authenticated Data for AES-GCM. Binding the ciphertext to a
 * per-drop `sealId` means a ciphertext cannot be transplanted under a different
 * seal without the GCM tag check failing. The string is reconstructed at
 * decrypt time from the (authenticated) sealId carried in the payload.
 */
function sealedAad(sealId: string): Uint8Array {
  return textEncoder.encode(`shippie-sealed-drop:v${SEALED_PAYLOAD_VERSION}:${sealId}`);
}

/** Encrypt content under a raw 32-byte key, authenticated against `sealId`. */
export async function encryptSealedContent(
  input: SealedDropPayloadInput,
  keyBytes: Uint8Array,
  sealId: string,
): Promise<SealedPayloadData> {
  const iv = randomBytes(12);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    arrayBufferFromBytes(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const plaintext = textEncoder.encode(JSON.stringify({ kind: input.kind, content: input.content }));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(iv), additionalData: arrayBufferFromBytes(sealedAad(sealId)) },
      cryptoKey,
      arrayBufferFromBytes(plaintext),
    ),
  );
  return {
    v: SEALED_PAYLOAD_VERSION,
    sealId,
    iv: base64Url(iv),
    ciphertext: base64Url(ciphertext),
  };
}

/**
 * Decrypt a sealed payload with the key from the URL fragment. Throws if the
 * key is wrong, the ciphertext was tampered with, or the sealId was swapped
 * (AAD mismatch). This is the same operation the inline loader performs in the
 * browser; kept in sync and exercised directly by tests.
 */
export async function decryptSealedPayload(args: {
  key: string;
  payload: SealedPayloadData;
}): Promise<SealedDropPayloadInput> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    arrayBufferFromBytes(base64UrlDecode(args.key)),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const bytes = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferFromBytes(base64UrlDecode(args.payload.iv)),
      additionalData: arrayBufferFromBytes(sealedAad(args.payload.sealId)),
    },
    cryptoKey,
    arrayBufferFromBytes(base64UrlDecode(args.payload.ciphertext)),
  );
  const decoded = JSON.parse(textDecoder.decode(bytes)) as { kind: SealedDropKind; content: string };
  return { title: '', kind: decoded.kind, content: decoded.content };
}

export async function buildSealedDropPayload(input: SealedDropPayloadInput): Promise<SealedDropPayload> {
  const keyBytes = randomBytes(32);
  const sealId = base64Url(randomBytes(16));
  const data = await encryptSealedContent(input, keyBytes, sealId);
  return {
    loaderHtml: sealedLoaderHtml({
      title: input.title,
      sealId: data.sealId,
      iv: data.iv,
      ciphertext: data.ciphertext,
    }),
    key: base64Url(keyBytes),
  };
}

export function appendSealedDropKey(url: string, key: string): string {
  const base = url.split('#')[0] ?? url;
  return `${base}#key=${encodeURIComponent(key)}`;
}

function sealedLoaderHtml(input: { title: string; sealId: string; iv: string; ciphertext: string }): string {
  const title = escapeHtml(input.title);
  return `<!doctype html>
<html data-shippie-sealed-drop="v1">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>${title}</title>
  <style>
    html, body { margin: 0; width: 100%; min-height: 100dvh; background: #111; color: #f7efe2; }
    body { font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    iframe { display: block; width: 100%; height: 100dvh; border: 0; background: white; }
    .status { min-height: 100dvh; display: grid; place-items: center; padding: 24px; box-sizing: border-box; }
  </style>
</head>
<body>
  <main class="status" id="status">Unlocking sealed item...</main>
  <script id="sealed-payload" type="application/json">{"v":${SEALED_PAYLOAD_VERSION},"sealId":"${input.sealId}","iv":"${input.iv}","ciphertext":"${input.ciphertext}"}</script>
  <script>
    const sealedCsp = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
    const b64 = (value) => {
      const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
      const raw = atob(padded);
      const out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    };
    const keyFromHash = () => {
      const params = new URLSearchParams(location.hash.replace(/^#/, ''));
      return params.get('key');
    };
    const wrap = (payload) => {
      const content = payload.kind === 'svg'
        ? '<!doctype html><meta charset="utf-8"><body style="margin:0">' + payload.content
        : payload.content;
      return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + sealedCsp.replace(/"/g, '&quot;') + '">' + content;
    };
    (async () => {
      const key = keyFromHash();
      if (!key) throw new Error('Missing sealed item key.');
      const payload = JSON.parse(document.getElementById('sealed-payload').textContent);
      if (payload.v !== 1) throw new Error('Unsupported sealed item format.');
      const aad = new TextEncoder().encode('shippie-sealed-drop:v' + payload.v + ':' + payload.sealId);
      const cryptoKey = await crypto.subtle.importKey('raw', b64(key), { name: 'AES-GCM' }, false, ['decrypt']);
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(payload.iv), additionalData: aad }, cryptoKey, b64(payload.ciphertext));
      const decoded = JSON.parse(new TextDecoder().decode(bytes));
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.srcdoc = wrap(decoded);
      document.body.replaceChildren(frame);
    })().catch((error) => {
      document.getElementById('status').textContent = error.message || 'Could not unlock this sealed item.';
    });
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// v2 — sealed-from-Shippie for ANY format. The R2 object is raw ciphertext of
// the file's bytes (not a JSON-wrapped HTML/SVG string). The server only ever
// holds ciphertext + the (non-secret) render metadata. The recipient's browser
// fetches `./__ciphertext`, reads the key from the URL fragment, decrypts, and
// renders by format inside a sandbox. v1 above stays for legacy Drops.
// ---------------------------------------------------------------------------

/** Wire-format version for the v2 raw-bytes seal. */
export const SEALED_BYTES_VERSION = 2;

export interface SealedDropBytesMeta {
  /** Client-generated 16-byte id (base64url) binding ciphertext to this seal via AAD. */
  sealId: string;
  /** The artefact's MIME type (non-secret; drives the viewer choice). */
  mime: string;
  /** Original file name (non-secret). */
  name: string;
  /** Plaintext byte length (non-secret). */
  size: number;
  /** Friendly format group from describeDropFile (non-secret). */
  formatGroup: string;
}

export interface SealedDropBytes {
  /** AES-256-GCM ciphertext of the raw bytes (base64url). */
  ciphertext: string;
  /** 12-byte AES-GCM IV (base64url). */
  iv: string;
  /** Raw 32-byte key (base64url) — lives in the URL fragment, never reaches Shippie. */
  key: string;
  meta: SealedDropBytesMeta;
}

function sealedBytesAad(sealId: string): Uint8Array {
  return textEncoder.encode(`shippie-sealed-drop:v${SEALED_BYTES_VERSION}:${sealId}`);
}

/**
 * Seal arbitrary file bytes (any format) under a fresh AES-256-GCM key, IV and
 * sealId. Returns the ciphertext + iv + key (all base64url) plus the non-secret
 * render metadata. The key is meant to ride in the recipient URL's `#key=`
 * fragment; the ciphertext is the only thing uploaded to Shippie.
 */
export async function sealDropBytes(
  bytes: Uint8Array,
  mime: string,
  name: string,
): Promise<SealedDropBytes> {
  const keyBytes = randomBytes(32);
  const sealId = base64Url(randomBytes(16));
  const iv = randomBytes(12);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    arrayBufferFromBytes(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(iv), additionalData: arrayBufferFromBytes(sealedBytesAad(sealId)) },
      cryptoKey,
      arrayBufferFromBytes(bytes),
    ),
  );
  return {
    ciphertext: base64Url(ciphertext),
    iv: base64Url(iv),
    key: base64Url(keyBytes),
    meta: {
      sealId,
      mime,
      name,
      size: bytes.byteLength,
      formatGroup: describeDropFile(name).group,
    },
  };
}

/**
 * Decrypt a v2 sealed Drop back to its raw bytes. Throws (fails closed) if the
 * key is wrong, the ciphertext was tampered with, or the sealId was swapped
 * (AAD mismatch). Mirrors the inline loader's browser-side decrypt.
 */
export async function decryptDropBytesV2(args: {
  key: string;
  sealId: string;
  iv: string;
  ciphertext: string;
}): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    arrayBufferFromBytes(base64UrlDecode(args.key)),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const bytes = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferFromBytes(base64UrlDecode(args.iv)),
      additionalData: arrayBufferFromBytes(sealedBytesAad(args.sealId)),
    },
    cryptoKey,
    arrayBufferFromBytes(base64UrlDecode(args.ciphertext)),
  );
  return new Uint8Array(bytes);
}

export interface SealedUniversalLoaderInput {
  id: string;
  mime: string;
  formatGroup: string;
  name: string;
  title: string;
  expiresAt: string;
  /** The apex origin (e.g. https://shippie.app) that hosts the /f reply page. */
  apexOrigin?: string;
  /**
   * When the drop is bound to a FEEDBACK collection, the loader surfaces a
   * "Reply →" LINK to `${apexOrigin}/f/${id}`. Board collections are excluded
   * (they have their own /b flow). Undefined for non-collecting drops.
   */
  collecting?: { mode: string; prompt?: string | null; cta?: string | null };
}

/**
 * Server-rendered shell for a v2 sealed Drop. Holds NO ciphertext and NO key.
 * The inline JS fetches `./__ciphertext` same-origin, reads `#key` from the URL
 * fragment, decrypts (AES-256-GCM, AAD bound to the sealId carried in the
 * envelope), then renders by format family inside a sandbox.
 *
 * Wire contract: `__ciphertext` returns a small JSON envelope
 * `{ v, sealId, iv, ct }` (ct = base64url ciphertext), so the loader has
 * everything it needs except the key (which only ever lives in the fragment).
 *
 * Self-contained (no imports) and CSP-compatible (`script-src 'unsafe-inline'`).
 */
export function sealedUniversalLoaderHtml(input: SealedUniversalLoaderInput): string {
  const title = escapeHtml(input.title || input.name || 'Sealed item');
  const meta = {
    v: SEALED_BYTES_VERSION,
    mime: input.mime,
    formatGroup: input.formatGroup,
    name: input.name,
    expiresAt: input.expiresAt,
  };
  // On-brand "Reply →" bar for feedback-collecting drops. A plain LINK to the
  // standalone /f/<id> page (which performs all the ECIES sealing) — NO inline
  // crypto, NO public key, NO CSP change, NO iframe. Board collections excluded
  // (they have their own /b flow). Pre-escaped here and embedded into `meta` so
  // the inline JS can re-append it as a fixed bar after each render (the render
  // helpers call replaceChildren, so it must persist like the floating-dl link).
  let replyBarHtml = '';
  const hasPrompt = input.collecting?.mode === 'feedback' && input.apexOrigin && input.collecting.prompt && input.collecting.prompt.trim();
  if (input.collecting?.mode === 'feedback' && input.apexOrigin) {
    const href = escapeHtml(`${input.apexOrigin}/f/${input.id}`);
    const promptText = input.collecting.prompt ? input.collecting.prompt.trim() : '';
    const promptHtml = promptText ? `<span class="reply-prompt">${escapeHtml(promptText)}</span>` : '';
    const ctaText = input.collecting.cta && input.collecting.cta.trim() ? input.collecting.cta.trim() : 'Reply →';
    replyBarHtml = `<div class="reply-bar">${promptHtml}<a class="reply-link" href="${href}" target="_top">${escapeHtml(ctaText)}</a></div>`;
  }
  const metaWithReply = { ...meta, replyBarHtml };
  // Embedded as JSON so the inline JS can branch by format without re-parsing.
  const metaJson = JSON.stringify(metaWithReply).replace(/</g, '\\u003c');
  const promptCss = hasPrompt ? '.reply-bar .reply-prompt { color: rgba(247,239,226,0.72); font-size: 14px; }' : '';
  return `<!doctype html>
<html data-shippie-sealed-drop="v2">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>${title}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0807;
      --surface: rgba(32, 28, 23, 0.58);
      --surface-soft: rgba(247, 239, 226, 0.035);
      --line: rgba(247, 239, 226, 0.14);
      --line-bright: rgba(232, 96, 60, 0.58);
      --text: #f1e8d9;
      --muted: rgba(241, 232, 217, 0.62);
      --faint: rgba(241, 232, 217, 0.42);
      --accent: #e8603c;
      --sage: #a7cf8c;
      --r: 22px;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 100%; min-height: 100dvh; background: var(--bg); color: var(--text); }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.45;
      overflow-x: clip;
    }
    body::before {
      content: "";
      position: fixed;
      inset: 0;
      pointer-events: none;
      background:
        radial-gradient(circle at 50% 12%, rgba(232, 96, 60, 0.16), transparent 34rem),
        linear-gradient(rgba(247,239,226,0.028) 1px, transparent 1px),
        linear-gradient(90deg, rgba(247,239,226,0.024) 1px, transparent 1px);
      background-size: auto, 44px 44px, 44px 44px;
      opacity: 0.7;
    }
    button, a { font: inherit; }
    .status {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px;
      color: var(--muted);
      text-align: center;
    }
    .viewer {
      position: relative;
      min-height: 100dvh;
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      gap: 18px;
      padding: calc(18px + env(safe-area-inset-top)) clamp(14px, 4vw, 34px) calc(18px + env(safe-area-inset-bottom));
    }
    .viewer-head {
      position: relative;
      z-index: 2;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 16px;
      align-items: center;
      width: min(1180px, 100%);
      margin: 0 auto;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: var(--r);
      background: var(--surface-soft);
    }
    .viewer-kicker {
      margin: 0 0 3px;
      color: var(--faint);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.18em;
      text-transform: uppercase;
    }
    .viewer-title {
      margin: 0;
      color: var(--text);
      font-size: clamp(18px, 2.5vw, 28px);
      font-weight: 720;
      overflow-wrap: anywhere;
    }
    .viewer-meta {
      margin: 4px 0 0;
      color: var(--muted);
      font-size: 13px;
      overflow-wrap: anywhere;
    }
    .viewer-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: flex-end;
    }
    .btn {
      min-height: 42px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 0 15px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: rgba(247, 239, 226, 0.035);
      color: var(--text);
      text-decoration: none;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { border-color: rgba(247, 239, 226, 0.28); }
    .btn.primary {
      border-color: var(--line-bright);
      background: rgba(232, 96, 60, 0.18);
      color: #ff8667;
    }
    .stage {
      position: relative;
      z-index: 1;
      width: min(1180px, 100%);
      min-height: 0;
      margin: 0 auto;
      display: grid;
      place-items: center;
      padding: 8px 0;
    }
    .image-stage img,
    .video-stage video {
      display: block;
      max-width: 100%;
      max-height: min(76dvh, 880px);
      object-fit: contain;
      border-radius: 18px;
      border: 1px solid var(--line);
      background: #050403;
      box-shadow: 0 24px 90px rgba(0,0,0,0.34);
    }
    .audio-card,
    .file-card {
      width: min(520px, 100%);
      display: grid;
      gap: 16px;
      justify-items: start;
      padding: clamp(18px, 5vw, 30px);
      border: 1px solid var(--line);
      border-radius: var(--r);
      background: var(--surface);
    }
    .audio-card audio { width: 100%; }
    .file-card h2 { margin: 0; font-size: 24px; }
    .file-card p { margin: 0; color: var(--muted); }
    .text-doc {
      width: min(840px, 100%);
      max-height: 74dvh;
      overflow: auto;
      margin: 0;
      padding: clamp(16px, 4vw, 28px);
      border: 1px solid var(--line);
      border-radius: var(--r);
      background: var(--surface);
      color: var(--text);
      white-space: pre-wrap;
      word-break: break-word;
      font: 14px/1.65 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .doc-frame {
      width: 100%;
      height: min(78dvh, 900px);
      border: 1px solid var(--line);
      border-radius: var(--r);
      background: #111;
    }
    .reply-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 10; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px 16px; padding: 12px 16px; box-sizing: border-box; background: rgba(17,17,17,0.92); border-top: 1px solid rgba(247,239,226,0.2); text-align: center; }
    ${promptCss}
    .reply-bar .reply-link { display: inline-block; padding: 8px 16px; min-height: 44px; line-height: 28px; box-sizing: border-box; border: 1px solid #f7efe2; border-radius: 999px; color: #f7efe2; text-decoration: none; background: transparent; }
    @media (max-width: 680px) {
      .viewer { gap: 12px; padding-inline: 12px; }
      .viewer-head { grid-template-columns: minmax(0, 1fr); border-radius: 18px; }
      .viewer-actions { justify-content: flex-start; }
      .btn { flex: 1 1 auto; min-width: 0; padding-inline: 12px; }
      .image-stage img,
      .video-stage video,
      .doc-frame { border-radius: 16px; max-height: 66dvh; }
      .text-doc { max-height: 64dvh; }
    }
  </style>
</head>
<body>
  <main class="status" id="status">Unlocking sealed item...</main>
  <script id="sealed-meta" type="application/json">${metaJson}</script>
  <script>
    // Inner CSP applied to html renders inside the sandboxed iframe.
    var innerCsp = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
    var activeDownloadUrl = '';
    function b64(value) {
      var padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
      var raw = atob(padded);
      var out = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    function keyFromHash() {
      var params = new URLSearchParams(location.hash.replace(/^#/, ''));
      return params.get('key');
    }
    function escapeHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function statusMsg(msg) {
      var el = document.getElementById('status');
      if (el) el.textContent = msg;
    }
    function cleanUrl() {
      return location.origin + location.pathname + location.search + location.hash;
    }
    function humanSize(bytes) {
      bytes = Math.max(0, Number(bytes) || 0);
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + ' KB';
      if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
      return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
    }
    function fileKind(mime, group) {
      if (mime.indexOf('image/') === 0) return 'Image';
      if (mime.indexOf('audio/') === 0) return 'Audio';
      if (mime.indexOf('video/') === 0) return 'Video';
      if (mime === 'application/pdf') return 'PDF';
      if (mime.indexOf('text/') === 0 || mime === 'application/json' || mime === 'application/xml') return 'Text';
      return group || 'File';
    }
    function setDownloadUrl(blob) {
      if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
      activeDownloadUrl = URL.createObjectURL(blob);
      return activeDownloadUrl;
    }
    function copyLink(button) {
      var value = cleanUrl();
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(value).then(function () {
        var old = button.textContent;
        button.textContent = 'Copied';
        setTimeout(function () { button.textContent = old; }, 1400);
      }).catch(function () {});
    }
    function shareLink(button, name) {
      var value = cleanUrl();
      if (navigator.share) {
        navigator.share({ title: name || 'Shipped item', url: value }).catch(function () {});
        return;
      }
      copyLink(button);
    }
    function wrapDoc(text, isSvg) {
      var content = isSvg
        ? '<!doctype html><meta charset="utf-8"><body style="margin:0">' + text
        : text;
      return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + innerCsp.replace(/"/g, '&quot;') + '">' + content;
    }
    function viewerShell(kind, name, mime, blob, content) {
      var downloadUrl = setDownloadUrl(blob);
      var root = document.createElement('main');
      root.className = 'viewer';

      var head = document.createElement('header');
      head.className = 'viewer-head';
      var copy = document.createElement('button');
      copy.className = 'btn';
      copy.type = 'button';
      copy.textContent = 'Copy link';
      copy.onclick = function () { copyLink(copy); };
      var share = document.createElement('button');
      share.className = 'btn';
      share.type = 'button';
      share.textContent = 'Share';
      share.onclick = function () { shareLink(share, name); };
      var dl = document.createElement('a');
      dl.className = 'btn primary';
      dl.href = downloadUrl;
      dl.download = name || 'download';
      dl.textContent = 'Download';
      head.innerHTML =
        '<div><p class="viewer-kicker">Shippie</p><h1 class="viewer-title">' + escapeHtml(name || 'Shipped item') + '</h1><p class="viewer-meta">' +
        escapeHtml(kind) + ' · ' + escapeHtml(humanSize(blob.size)) + (mime ? ' · ' + escapeHtml(mime) : '') +
        '</p></div><div class="viewer-actions"></div>';
      var actions = head.querySelector('.viewer-actions');
      actions.appendChild(copy);
      actions.appendChild(share);
      actions.appendChild(dl);

      var stage = document.createElement('section');
      stage.className = 'stage';
      stage.appendChild(content);
      root.appendChild(head);
      root.appendChild(stage);
      document.body.replaceChildren(root);
    }
    function renderHtml(bytes, blob, name, mime, group) {
      var text = new TextDecoder().decode(bytes);
      var frame = document.createElement('iframe');
      frame.className = 'doc-frame';
      frame.setAttribute('sandbox', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.src = URL.createObjectURL(new Blob([wrapDoc(text, false)], { type: 'text/html' }));
      viewerShell(fileKind(mime, group) + ' preview', name, mime, blob, frame);
    }
    function renderBlobMedia(blob, mime, name, group) {
      var url = URL.createObjectURL(blob);
      var wrap = document.createElement('div');
      var el;
      if (mime.indexOf('image/') === 0) {
        wrap.className = 'image-stage';
        el = document.createElement('img');
        el.src = url;
        el.alt = name || '';
      } else if (mime.indexOf('audio/') === 0) {
        wrap.className = 'audio-card';
        el = document.createElement('audio');
        el.controls = true;
        el.src = url;
      } else if (mime.indexOf('video/') === 0) {
        wrap.className = 'video-stage';
        el = document.createElement('video');
        el.controls = true;
        el.src = url;
      }
      if (el) wrap.appendChild(el);
      viewerShell(fileKind(mime, group), name, mime, blob, wrap);
    }
    function renderPdf(blob, name, mime, group) {
      var url = URL.createObjectURL(blob);
      var frame = document.createElement('iframe');
      frame.className = 'doc-frame';
      frame.src = url;
      frame.setAttribute('referrerpolicy', 'no-referrer');
      viewerShell(fileKind(mime, group), name, mime, blob, frame);
    }
    function renderText(bytes, blob, name, mime, group) {
      var text = new TextDecoder().decode(bytes);
      var pre = document.createElement('pre');
      pre.className = 'text-doc';
      pre.textContent = text; // escaped via textContent — NO markdown/CSV parser
      viewerShell(fileKind(mime, group), name, mime, blob, pre);
    }
    function renderDownloadCard(blob, name, mime, group) {
      var card = document.createElement('div');
      card.className = 'file-card';
      card.innerHTML = '<p class="viewer-kicker">' + escapeHtml(group || 'File') + '</p><h2>' + escapeHtml(name || 'Sealed file') + '</h2><p>This format is not previewable here. Download it when you are ready.</p>';
      viewerShell(fileKind(mime, group), name, mime, blob, card);
    }
    function ciphertextHref() {
      var base = new URL(location.href);
      base.hash = '';
      base.search = '';
      if (!base.pathname.endsWith('/') && /\\/drp-[a-f0-9]{12}$/.test(base.pathname)) {
        base.pathname += '/';
      }
      return new URL('__ciphertext', base).href;
    }
    // Re-attach the (server-escaped, trusted) Reply bar. The render helpers call
    // document.body.replaceChildren, which would drop a static bar — so it lives
    // outside the artefact container and is (re)appended like the floating-dl.
    function addReplyBar(html) {
      if (!html) return;
      var existing = document.querySelector('.reply-bar');
      if (existing) existing.remove();
      var holder = document.createElement('div');
      holder.innerHTML = html; // trusted: built + escaped server-side
      var bar = holder.firstElementChild;
      if (bar) document.body.appendChild(bar);
    }
    (function () {
      var meta = JSON.parse(document.getElementById('sealed-meta').textContent);
      var mime = meta.mime || 'application/octet-stream';
      var name = meta.name || 'download';
      var group = meta.formatGroup || 'File';
      var replyBarHtml = meta.replyBarHtml || '';
      addReplyBar(replyBarHtml);
      var key = keyFromHash();
      if (!key) { statusMsg('Missing sealed item key — open the full link you were given.'); return; }
      fetch(ciphertextHref(), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then(function (res) {
          if (!res.ok) throw new Error('Could not load this sealed item.');
          return res.json();
        })
        .then(function (env) {
          if (env.v !== ${SEALED_BYTES_VERSION}) throw new Error('Unsupported sealed item format.');
          var aad = new TextEncoder().encode('shippie-sealed-drop:v' + env.v + ':' + env.sealId);
          return crypto.subtle.importKey('raw', b64(key), { name: 'AES-GCM' }, false, ['decrypt']).then(function (ck) {
            return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv), additionalData: aad }, ck, b64(env.ct));
          });
        })
        .then(function (buf) {
          var bytes = new Uint8Array(buf);
          var blob = new Blob([bytes], { type: mime });
          if (mime === 'image/svg+xml' || /\\.svg$/i.test(name)) {
            renderBlobMedia(blob, mime, name, group);
          } else if (group === 'Web pages' || mime === 'text/html') {
            renderHtml(bytes, blob, name, mime, group);
          } else if (group === 'Images' || mime.indexOf('image/') === 0) {
            renderBlobMedia(blob, mime, name, group);
          } else if (group === 'Audio & video' || mime.indexOf('audio/') === 0 || mime.indexOf('video/') === 0) {
            renderBlobMedia(blob, mime, name, group);
          } else if (mime === 'application/pdf' || /\\.pdf$/i.test(name)) {
            renderPdf(blob, name, mime, group);
          } else if (group === 'Documents' || group === 'Data' || mime.indexOf('text/') === 0 || mime === 'application/json' || mime === 'application/xml') {
            renderText(bytes, blob, name, mime, group);
          } else {
            renderDownloadCard(blob, name, mime, group);
          }
          addReplyBar(replyBarHtml); // re-attach after the render replaced the body
        })
        .catch(function (error) {
          statusMsg((error && error.message) || 'Could not unlock this sealed item.');
        });
    })();
  </script>
</body>
</html>`;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function arrayBufferFromBytes(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function base64Url(bytes: Uint8Array): string {
  const binary: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary.push(String.fromCharCode(...bytes.slice(i, i + 0x8000)));
  }
  return btoa(binary.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
