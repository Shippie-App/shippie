import AdmZip from 'adm-zip';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';

export type DropPrivacy = 'shareable' | 'sealed';
export type DropSource = 'api' | 'mcp' | 'cli' | 'web';

export interface DropCreateOptions {
  path?: string;
  files?: Record<string, string | Uint8Array | Buffer>;
  htmlContent?: string;
  svgContent?: string;
  title?: string;
  ttlHours?: number;
  privacy?: DropPrivacy;
  source?: DropSource;
}

export interface DropCreateResult {
  ok: boolean;
  id?: string;
  url?: string;
  status?: number;
  expiresAt?: string;
  deleteToken?: string;
  files?: number;
  totalBytes?: number;
  error?: string;
  reason?: string;
  retryAfterMs?: number;
  scan?: unknown;
}

export interface DropDeleteOptions {
  id: string;
  deleteToken?: string;
}

export interface DropDeleteResult {
  ok: boolean;
  status?: number;
  error?: string;
}

interface InternalCtx {
  apiUrl: string;
  token: string | null;
}

export async function createDrop(
  ctx: InternalCtx,
  opts: DropCreateOptions,
): Promise<DropCreateResult> {
  const sealedKey =
    opts.privacy === 'sealed'
      ? await buildSealedDropPayload(opts)
      : null;
  if (sealedKey && !sealedKey.ok) return { ok: false, error: sealedKey.error };

  const form = await buildDropForm(
    sealedKey?.ok
      ? {
          htmlContent: sealedKey.loaderHtml,
          title: opts.title,
          ttlHours: opts.ttlHours,
          privacy: 'sealed',
          source: opts.source,
        }
      : opts,
  );
  if (!form.ok) return { ok: false, error: form.error };

  const source = opts.source ?? 'api';
  const headers: Record<string, string> = {
    origin: normalizedOrigin(ctx.apiUrl),
    'x-shippie-source': source,
  };
  if (ctx.token) headers.authorization = `Bearer ${ctx.token}`;

  const res = await fetch(`${ctx.apiUrl}/api/drops`, {
    method: 'POST',
    body: form.form,
    headers,
  });

  const json = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: typeof json.error === 'string' ? json.error : res.statusText,
      reason: typeof json.reason === 'string' ? json.reason : undefined,
      retryAfterMs: typeof json.retry_after_ms === 'number' ? json.retry_after_ms : undefined,
      scan: json.scan,
    };
  }

  const url = typeof json.url === 'string' ? json.url : undefined;
  return {
    ok: true,
    status: res.status,
    id: typeof json.id === 'string' ? json.id : undefined,
    url: sealedKey?.ok && url ? appendFragmentKey(url, sealedKey.key) : url,
    expiresAt: typeof json.expires_at === 'string' ? json.expires_at : undefined,
    deleteToken: typeof json.delete_token === 'string' ? json.delete_token : undefined,
    files: typeof json.files === 'number' ? json.files : undefined,
    totalBytes: typeof json.total_bytes === 'number' ? json.total_bytes : undefined,
  };
}

export async function deleteDrop(
  ctx: InternalCtx,
  opts: DropDeleteOptions,
): Promise<DropDeleteResult> {
  const headers: Record<string, string> = {};
  if (ctx.token) headers.authorization = `Bearer ${ctx.token}`;
  if (!ctx.token && opts.deleteToken) headers.authorization = `DropDelete ${opts.deleteToken}`;
  if (ctx.token && opts.deleteToken) headers['x-shippie-drop-delete-token'] = opts.deleteToken;

  const res = await fetch(`${ctx.apiUrl}/api/drops/${encodeURIComponent(opts.id)}`, {
    method: 'DELETE',
    headers,
  });

  const json = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: typeof json.error === 'string' ? json.error : res.statusText,
    };
  }
  return { ok: true, status: res.status };
}

async function buildDropForm(opts: DropCreateOptions): Promise<
  | { ok: true; form: FormData }
  | { ok: false; error: string }
> {
  const form = new FormData();
  let hasContent = false;

  if (opts.path) {
    const packaged = packageDropPath(opts.path);
    if (!packaged.ok) return packaged;
    form.append(packaged.field, new Blob([blobPartFromBytes(packaged.bytes)]), packaged.filename);
    hasContent = true;
  }

  if (opts.htmlContent != null) {
    form.append('html_content', opts.htmlContent);
    hasContent = true;
  }
  if (opts.svgContent != null) {
    form.append('svg_content', opts.svgContent);
    hasContent = true;
  }

  if (opts.files) {
    for (const [path, value] of Object.entries(opts.files)) {
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
      form.append('files', new Blob([blobPartFromBytes(bytes)]), path);
      hasContent = true;
    }
  }

  if (!hasContent) return { ok: false, error: 'drop_needs_content' };
  if (opts.title) form.append('title', opts.title);
  if (opts.privacy) form.append('privacy', opts.privacy);
  if (opts.ttlHours != null) form.append('ttl_hours', String(opts.ttlHours));
  if (opts.source) form.append('source', opts.source);

  return { ok: true, form };
}

/** Sealed payload wire-format version; mirrors apps/platform sealed-client. */
const SEALED_PAYLOAD_VERSION = 1;

async function buildSealedDropPayload(opts: DropCreateOptions): Promise<
  | { ok: true; loaderHtml: string; key: string }
  | { ok: false; error: string }
> {
  const entry = readSealedEntry(opts);
  if (!entry.ok) return entry;

  const keyBytes = randomBytes(32);
  const iv = randomBytes(12);
  const sealId = base64Url(randomBytes(16));
  const aad = new TextEncoder().encode(`shippie-sealed-drop:v${SEALED_PAYLOAD_VERSION}:${sealId}`);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const plaintext = new TextEncoder().encode(JSON.stringify({
    kind: entry.kind,
    content: entry.content,
  }));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, cryptoKey, plaintext),
  );
  return {
    ok: true,
    loaderHtml: sealedLoaderHtml({
      title: opts.title ?? 'Sealed Drop',
      sealId,
      iv: base64Url(iv),
      ciphertext: base64Url(ciphertext),
    }),
    key: base64Url(keyBytes),
  };
}

function readSealedEntry(opts: DropCreateOptions):
  | { ok: true; kind: 'html' | 'svg'; content: string }
  | { ok: false; error: string } {
  if (opts.htmlContent != null) return { ok: true, kind: 'html', content: opts.htmlContent };
  if (opts.svgContent != null) return { ok: true, kind: 'svg', content: opts.svgContent };
  if (opts.files) {
    const entries = Object.entries(opts.files);
    const index = entries.find(([path]) => path === 'index.html' || path === 'index.svg');
    if (!index || entries.length !== 1) {
      return { ok: false, error: 'sealed_drops_support_single_index_html_or_svg' };
    }
    const [path, value] = index;
    const content = typeof value === 'string'
      ? value
      : new TextDecoder().decode(value);
    return { ok: true, kind: path.endsWith('.svg') ? 'svg' : 'html', content };
  }
  if (opts.path) {
    const absolute = resolve(opts.path);
    if (!existsSync(absolute)) return { ok: false, error: `path not found: ${absolute}` };
    const stat = statSync(absolute);
    if (!stat.isFile()) return { ok: false, error: 'sealed_drops_support_single_html_or_svg_file' };
    const ext = extname(absolute).toLowerCase();
    if (ext !== '.html' && ext !== '.htm' && ext !== '.svg') {
      return { ok: false, error: 'sealed_drops_support_single_html_or_svg_file' };
    }
    return {
      ok: true,
      kind: ext === '.svg' ? 'svg' : 'html',
      content: readFileSync(absolute, 'utf8'),
    };
  }
  return { ok: false, error: 'drop_needs_content' };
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
  <main class="status" id="status">Unlocking sealed Drop...</main>
  <script id="sealed-payload" type="application/json">{"v":${SEALED_PAYLOAD_VERSION},"sealId":"${input.sealId}","iv":"${input.iv}","ciphertext":"${input.ciphertext}"}</script>
  <script>
    const sealedCsp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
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
      if (!key) throw new Error('Missing sealed Drop key.');
      const payload = JSON.parse(document.getElementById('sealed-payload').textContent);
      if (payload.v !== 1) throw new Error('Unsupported sealed Drop format.');
      const aad = new TextEncoder().encode('shippie-sealed-drop:v' + payload.v + ':' + payload.sealId);
      const cryptoKey = await crypto.subtle.importKey('raw', b64(key), { name: 'AES-GCM' }, false, ['decrypt']);
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(payload.iv), additionalData: aad }, cryptoKey, b64(payload.ciphertext));
      const decoded = JSON.parse(new TextDecoder().decode(bytes));
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.srcdoc = wrap(decoded);
      document.body.replaceChildren(frame);
    })().catch((error) => {
      document.getElementById('status').textContent = error.message || 'Could not unlock this sealed Drop.';
    });
  </script>
</body>
</html>`;
}

function packageDropPath(path: string):
  | { ok: true; field: 'zip' | 'file'; bytes: Uint8Array; filename: string }
  | { ok: false; error: string } {
  const absolute = resolve(path);
  if (!existsSync(absolute)) return { ok: false, error: `path not found: ${absolute}` };

  const stat = statSync(absolute);
  if (stat.isDirectory()) {
    const zip = new AdmZip();
    zip.addLocalFolder(absolute);
    return {
      ok: true,
      field: 'zip',
      bytes: zip.toBuffer(),
      filename: `${basename(absolute) || 'drop'}.zip`,
    };
  }

  if (!stat.isFile()) return { ok: false, error: `unsupported path: ${absolute}` };
  const ext = extname(absolute).toLowerCase();
  if (ext === '.zip') {
    return { ok: true, field: 'zip', bytes: readFileSync(absolute), filename: basename(absolute) };
  }
  if (ext === '.html' || ext === '.htm') {
    return { ok: true, field: 'file', bytes: readFileSync(absolute), filename: 'index.html' };
  }
  if (ext === '.svg') {
    return { ok: true, field: 'file', bytes: readFileSync(absolute), filename: 'index.svg' };
  }
  return {
    ok: false,
    error: `unsupported drop file type: ${ext || '(none)'} - pass a directory, .zip, .html, or .svg`,
  };
}

function normalizedOrigin(apiUrl: string): string {
  try {
    return new URL(apiUrl).origin;
  } catch {
    return 'https://shippie.app';
  }
}

function blobPartFromBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.byteLength);
  out.set(bytes);
  return out;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function appendFragmentKey(url: string, key: string): string {
  const separator = url.includes('#') ? '&' : '#';
  return `${url}${separator}key=${encodeURIComponent(key)}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}
