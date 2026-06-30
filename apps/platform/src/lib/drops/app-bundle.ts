// apps/platform/src/lib/drops/app-bundle.ts
import { zipSync, strToU8 } from 'fflate';

export type AppBundleEntry = { path: string; bytes: Uint8Array };

export class AppBundleError extends Error {
  constructor(
    public code: 'no_entry' | 'empty' | 'unsafe_path' | 'duplicate_path',
    message: string,
  ) {
    super(message);
    this.name = 'AppBundleError';
  }
}

const HTML_RE = /\.html?$/i;

export function entriesFromPaste(html: string): Record<string, Uint8Array> {
  return { 'index.html': strToU8(html) };
}

/** Normalize + harden one entry path. Returns '' for entries to skip. */
function safePath(raw: string): string {
  if (raw.includes('\\')) throw new AppBundleError('unsafe_path', `Backslash paths aren't allowed: ${raw}`);
  if (/^[A-Za-z]:/.test(raw)) throw new AppBundleError('unsafe_path', `Absolute paths aren't allowed: ${raw}`);
  const path = raw.replace(/^\/+/, '');
  if (!path) return '';
  if (path.split('/').some((seg) => seg === '..' || seg === '.')) {
    throw new AppBundleError('unsafe_path', `Path traversal isn't allowed: ${raw}`);
  }
  return path;
}

export function entriesFromFiles(files: AppBundleEntry[]): Record<string, Uint8Array> {
  if (files.length === 0) throw new AppBundleError('empty', 'No files to drop.');

  // A single HTML file (any name) is the app — make it the entry.
  // Harden the input path FIRST (defense-in-depth) even though the output is
  // always index.html, so a malicious name is rejected, not silently dropped.
  if (files.length === 1 && HTML_RE.test(files[0].path)) {
    safePath(files[0].path); // throws on traversal / backslash / drive-absolute
    return { 'index.html': files[0].bytes };
  }

  const out: Record<string, Uint8Array> = {};
  for (const file of files) {
    const path = safePath(file.path);
    if (!path) continue;
    if (Object.prototype.hasOwnProperty.call(out, path)) {
      throw new AppBundleError('duplicate_path', `Two files map to the same path: ${path}`);
    }
    out[path] = file.bytes;
  }
  if (Object.keys(out).length === 0) throw new AppBundleError('empty', 'No usable files to drop.');
  if (!out['index.html']) {
    throw new AppBundleError('no_entry', 'No index.html at the root — add one, or drop a single HTML file.');
  }
  return out;
}

export function buildAppZip(entries: Record<string, Uint8Array>): Blob {
  if (Object.keys(entries).length === 0) throw new AppBundleError('empty', 'Nothing to package.');
  return new Blob([zipSync(entries, { level: 6 }) as BlobPart], { type: 'application/zip' });
}
