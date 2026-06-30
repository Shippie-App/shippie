/**
 * Zip extraction with zip-slip protection.
 *
 * Uses `fflate` — pure-JS, Worker-compatible (no node:fs / node:zlib).
 * apps/web's `adm-zip` doesn't deploy to CF (depends on node:zlib via
 * require()) so the SvelteKit Worker port switches to fflate.
 *
 * Sanitization (`sanitizeZipEntryPath` + `posixNormalize`) is ported
 * verbatim from apps/web/lib/deploy/index.ts:
 *   - reject backslashes (Windows separators)
 *   - reject absolute paths
 *   - reject `..` traversal that escapes the bucket-relative root
 *   - normalize `./` and collapse `..` segments
 */
import { unzipSync } from 'fflate';

/** Bound downstream work (sequential R2 puts, per-file scans) and reject abuse. */
const MAX_ZIP_ENTRIES = 5_000;
const MAX_ZIP_FILE_BYTES = 25 * 1024 * 1024; // 25MB per file
const MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024; // total uncompressed budget

/** Tagged error thrown from the unzip filter so a budget breach is distinguished
 *  from a parse failure. */
class ZipBudgetError extends Error {}

export interface ExtractedFiles {
  files: Map<string, Uint8Array>;
  totalBytes: number;
}

export interface ExtractError {
  ok: false;
  reason: string;
}

export type ExtractResult = ({ ok: true } & ExtractedFiles) | ExtractError;

export function extractZipSafe(zipBuffer: Uint8Array): ExtractResult {
  let entries: Record<string, Uint8Array>;
  let entryCount = 0;
  let declaredTotal = 0;
  try {
    // Enforce the decompression budget from the zip's declared (central-directory)
    // sizes BEFORE each entry is inflated — an honestly-declared bomb or oversized
    // member is rejected without ever allocating its bytes. Throwing aborts the
    // whole unzip. (A zip that LIES about sizes is still bounded by the route's
    // gross input-size cap; a fully-streaming output cap is the deeper hardening.)
    entries = unzipSync(zipBuffer, {
      filter(file) {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new ZipBudgetError(`Zip has too many entries (> ${MAX_ZIP_ENTRIES}).`);
        }
        if (file.originalSize > MAX_ZIP_FILE_BYTES) {
          throw new ZipBudgetError(`File too large in zip: ${file.name} (${file.originalSize} bytes).`);
        }
        declaredTotal += file.originalSize;
        if (declaredTotal > MAX_ZIP_TOTAL_BYTES) {
          throw new ZipBudgetError(`Zip decompresses to too much data (> ${MAX_ZIP_TOTAL_BYTES} bytes).`);
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ZipBudgetError) return { ok: false, reason: err.message };
    return { ok: false, reason: `zip_parse_failed: ${(err as Error).message}` };
  }

  const entryNames = Object.keys(entries);
  if (entryNames.length === 0) {
    return { ok: false, reason: 'Zip archive contains no files.' };
  }
  if (entryNames.length > MAX_ZIP_ENTRIES) {
    return { ok: false, reason: `Zip has too many entries (${entryNames.length} > ${MAX_ZIP_ENTRIES}).` };
  }

  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;

  for (const name of entryNames) {
    // fflate emits directory entries as zero-byte names ending in /.
    if (name.endsWith('/') && entries[name]!.byteLength === 0) continue;

    const safe = sanitizeZipEntryPath(name);
    if (!safe.ok) {
      return { ok: false, reason: `Unsafe path in zip: ${name}` };
    }
    const u8 = entries[name]!;
    if (u8.byteLength > MAX_ZIP_FILE_BYTES) {
      return { ok: false, reason: `File too large in zip: ${safe.path} (${u8.byteLength} bytes).` };
    }
    files.set(safe.path, u8);
    totalBytes += u8.byteLength;
  }

  if (files.size === 0) {
    return { ok: false, reason: 'Zip archive contains no files.' };
  }

  return { ok: true, files, totalBytes };
}

/**
 * Validate a zip entry's path. Returns the normalized safe path, or
 * `{ ok: false }` on traversal/absolute/pathological inputs.
 */
export function sanitizeZipEntryPath(raw: string): { ok: true; path: string } | { ok: false } {
  if (!raw) return { ok: false };
  if (raw.includes('\\')) return { ok: false };
  const stripped = raw.replace(/^\/+/, '');
  if (!stripped) return { ok: false };
  const normalized = posixNormalize(stripped);
  if (!normalized) return { ok: false };
  if (normalized.startsWith('/')) return { ok: false };
  if (normalized === '..' || normalized.startsWith('../')) return { ok: false };
  if (normalized.includes('/../')) return { ok: false };
  return { ok: true, path: normalized };
}

function posixNormalize(p: string): string {
  const parts = p.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0 || out[out.length - 1] === '..') {
        out.push('..');
      } else {
        out.pop();
      }
      continue;
    }
    out.push(part);
  }
  return out.join('/');
}
