/**
 * drop-submit — the single canonical "publish a Drop" flow.
 *
 * Files are sealed-from-Shippie by default: the artefact is AES-256-GCM
 * encrypted in the browser BEFORE upload, the server only stores ciphertext,
 * and the raw key rides in the returned URL's `#key=` fragment. The one
 * deliberate exception is a site-shaped ZIP: that publishes as a scanned Live
 * Drop so its assets can run from the Drop origin. Download remains explicit.
 */
import { appendSealedDropKey, sealDropBytes } from './sealed-client';
import { presealScan } from './preseal-scan';
import { isBlockedDropFile } from './accepted-types';
import type { CollectCreatePayload, CollectMode } from './collect-create';

export type ArtifactMode = 'html' | 'svg' | 'file';
export type DropMode = 'preview' | 'live';

export interface SubmitDropInput {
  mode: ArtifactMode;
  /** Source text for the 'html' / 'svg' modes. Ignored for 'file'. */
  text?: string;
  /** Selected file for 'file' mode. Ignored otherwise. */
  file?: File | null;
  /** Drop title; a sensible default is derived when blank. */
  title?: string;
  ttlHours: number;
  /** x-shippie-source header + source field. Defaults to 'web'. */
  source?: string;
  /**
   * When set, the Drop ALSO binds a sealed responses collection ("let people
   * respond"). The PUBLIC key + mode + prompt are sent in the POST; the private
   * half never leaves the caller. Omit for a plain one-way share.
   */
  collect?: CollectCreatePayload;
}

export interface SubmitDropResult {
  /** Raw API id. */
  id: string;
  /** Live URL — already carries the `#key=` fragment. */
  url: string;
  /** Echo of the title actually used (after defaulting). */
  title: string;
  /** Sealed by default; ZIP live sites are public/shareable so their assets can run. */
  privacy: 'sealed' | 'shareable';
  /** Wall-clock publish time in ms. */
  deployMs: number;
  /** Raw API payload, for callers that need extra fields. */
  payload: Record<string, unknown>;
  /** The sealed key fragment value (`#key=`). Absent for public Live Drops. */
  sealedKey?: string;
  /** Plaintext byte length + file count (always 1) for telemetry. */
  bytes: number;
  files: number;
  dropMode?: DropMode;
  entryKind?: string;
  /**
   * The bound responses collection, when `collect` was requested. Carries the
   * server-issued read token the caller needs to build the read/invite link.
   * Absent on a plain share.
   */
  collect?: { collectionId: string; readToken: string; mode: CollectMode };
}

export interface SubmitDropOptions {
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
}

/**
 * Turn the input (a file, or html/svg text) into the raw bytes + mime + name
 * that get sealed. Pure aside from `File.arrayBuffer()`.
 */
async function artifactBytes(input: SubmitDropInput): Promise<{ bytes: Uint8Array; mime: string; name: string }> {
  if (input.mode === 'file') {
    const file = input.file ?? null;
    if (!file) throw new Error('Pick a file to share first.');
    if (isBlockedDropFile(file.name)) throw new Error(blockedDropFileMessage());
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || mimeForName(file.name);
    return { bytes, mime, name: file.name };
  }
  const text = input.text ?? '';
  if (!text.trim()) throw new Error('Add some content first.');
  const enc = new TextEncoder();
  if (input.mode === 'svg') {
    return { bytes: enc.encode(text), mime: 'image/svg+xml', name: 'page.svg' };
  }
  return { bytes: enc.encode(text), mime: 'text/html', name: 'page.html' };
}

function mimeForName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'text/javascript';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return 'application/octet-stream';
}

export function isLiveSiteFile(file: File | null | undefined): boolean {
  return Boolean(file && /\.zip$/i.test(file.name));
}

/**
 * Build the JSON v2 create body for a Drop: pre-seal scan the bytes, seal them,
 * and return the ciphertext envelope + meta + the sealed key. The key is never
 * part of the returned body — the caller appends it to the result URL.
 */
export async function buildDropBody(input: SubmitDropInput): Promise<{
  body: string;
  sealedKey: string;
  title: string;
  bytes: number;
}> {
  const title = (input.title ?? '').trim() || defaultDropTitle(input);
  const source = input.source ?? 'web';
  const { bytes, mime, name } = await artifactBytes(input);

  const scan = presealScan(bytes, mime);
  if (!scan.ok) throw new Error(scan.reason);

  const sealed = await sealDropBytes(bytes, mime, name);
  const body = JSON.stringify({
    seal_version: 2,
    sealed: { v: 2, sealId: sealed.meta.sealId, iv: sealed.iv, ct: sealed.ciphertext },
    meta: sealed.meta,
    title,
    ttl_hours: input.ttlHours,
    source,
    // Only the PUBLIC key + mode + prompt (+ optional structured `fields`) are
    // sent. Omitted entirely on a plain share so the server binds no collection.
    ...(input.collect ? { collect: input.collect } : {}),
  });
  return { body, sealedKey: sealed.key, title, bytes: bytes.byteLength };
}

/**
 * Publish a Drop: pre-seal scan, seal, POST the ciphertext envelope to
 * /api/drops, then append the key fragment to the returned URL.
 */
export async function submitDrop(
  input: SubmitDropInput,
  options: SubmitDropOptions = {},
): Promise<SubmitDropResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const source = input.source ?? 'web';
  const started = now();

  if (input.mode === 'file' && isLiveSiteFile(input.file) && !input.collect) {
    return submitLiveDrop(input, { fetchImpl, now, started, source });
  }

  const { body, sealedKey, title, bytes } = await buildDropBody(input);

  const res = await fetchImpl('/api/drops', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-shippie-source': source },
    body,
  });
  const payload = await readJson(res);
  if (!res.ok) throw new Error(dropErrorMessage(payload, res));

  const rawUrl = String(payload.url ?? '');
  const url = appendSealedDropKey(rawUrl, sealedKey);

  const collectEcho =
    input.collect && payload.collect && typeof payload.collect === 'object'
      ? {
          collectionId: String((payload.collect as Record<string, unknown>).collection_id ?? ''),
          readToken: String((payload.collect as Record<string, unknown>).read_token ?? ''),
          mode: ((payload.collect as Record<string, unknown>).mode ?? input.collect.mode) as CollectMode,
        }
      : undefined;

  return {
    id: String(payload.id ?? ''),
    url,
    title,
    privacy: 'sealed',
    deployMs: now() - started,
    payload,
    sealedKey,
    bytes,
    files: 1,
    dropMode: 'preview',
    entryKind: String(payload.entry_kind ?? 'sealed'),
    collect: collectEcho,
  };
}

async function submitLiveDrop(
  input: SubmitDropInput,
  options: Required<Pick<SubmitDropOptions, 'fetchImpl' | 'now'>> & { started: number; source: string },
): Promise<SubmitDropResult> {
  const file = input.file ?? null;
  if (!file) throw new Error('Pick a file to share first.');
  if (!isLiveSiteFile(file)) throw new Error('Choose a ZIP with an index.html file.');
  if (isBlockedDropFile(file.name)) throw new Error(blockedDropFileMessage());

  const title = (input.title ?? '').trim() || defaultDropTitle(input);
  const form = new FormData();
  form.append('zip', file, file.name);
  form.append('drop_mode', 'live');
  form.append('privacy', 'shareable');
  form.append('ttl_hours', String(input.ttlHours));
  form.append('source', options.source);
  form.append('title', title);

  const res = await options.fetchImpl('/api/drops', {
    method: 'POST',
    headers: { 'x-shippie-source': options.source },
    body: form,
  });
  const payload = await readJson(res);
  if (!res.ok) throw new Error(dropErrorMessage(payload, res));

  return {
    id: String(payload.id ?? ''),
    url: String(payload.url ?? ''),
    title,
    privacy: 'shareable',
    deployMs: options.now() - options.started,
    payload,
    bytes: file.size,
    files: Number(payload.files ?? 1),
    dropMode: 'live',
    entryKind: String(payload.entry_kind ?? 'live-site'),
  };
}

export function defaultDropTitle(input: Pick<SubmitDropInput, 'mode' | 'file'>): string {
  if (input.mode === 'svg') return 'SVG shipment';
  if (input.file) return input.file.name || 'Shipped item';
  return 'HTML shipment';
}

/** Whether the given input is publishable (mirrors the form's canSubmit). */
export function canSubmitDrop(input: Pick<SubmitDropInput, 'mode' | 'text' | 'file'>): boolean {
  if (input.mode === 'file') {
    const file = input.file ?? null;
    if (!file) return false;
    return !isBlockedDropFile(file.name);
  }
  return (input.text ?? '').trim().length > 0;
}

async function readJson(res: Response): Promise<Record<string, any>> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

export function dropErrorMessage(payload: Record<string, any>, res: Response): string {
  if (typeof payload.reason === 'string') return payload.reason;
  if (typeof payload.error === 'string') {
    if (payload.error === 'rate_limited') {
      const retry = Number(payload.retry_after_ms ?? 0);
      return retry > 0
        ? `You've shared a lot just now — try again in ${formatRetry(retry)}.`
        : `You've shared a lot just now — give it a moment and try again.`;
    }
    if (payload.error === 'too_large') return `That file's a bit big — try a smaller one.`;
    if (payload.error === 'blocked_type') return blockedDropFileMessage();
    if (payload.error === 'forbidden') return `You do not have permission to change this shipped item.`;
    if (payload.error === 'drop_not_found') return `That shipped item is no longer available.`;
    if (payload.error === 'delete_failed') return `Delete did not finish. Try again in a moment.`;
    // Fall back: turn snake_case codes into plain words.
    return `Something went wrong: ${payload.error.replace(/_/g, ' ')}.`;
  }
  if (res.status === 429) return `You've shared a lot just now — give it a moment and try again.`;
  if (res.status >= 500) return `Our end hiccuped — please try again in a moment.`;
  return `That didn't go through (error ${res.status}). Please try again.`;
}

/**
 * Friendly, human size for a byte count — "12 KB", "1.4 MB". Used in the Drop
 * picker preview so people see the size of what they're about to share. Pure.
 */
export function humanFileSize(bytes: number): string {
  const size = Math.max(0, Number(bytes) || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/**
 * The single friendly line we show when someone tries to drop a file type we
 * won't host (an app or installer). Pure.
 */
export function blockedDropFileMessage(): string {
  return `We can't host apps or installers — try a page, image, PDF, or document instead.`;
}

function formatRetry(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  if (hours < 48) return `${hours}h`;
  return `${Math.max(1, Math.floor(hours / 24))}d`;
}
