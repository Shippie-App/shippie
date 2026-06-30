/**
 * dropApp() — wrap any small app in a trial drop and return an unlisted link.
 *
 * Reuses deployDirectory() (the trial=true path) for all packaging and
 * network logic — no new fetch/zip engine here.
 *
 * Copy discipline: result copy uses "drop"/"go live"/"unlisted"/"claim to
 * keep"/"on this device" — never "deploy"/"backend"/"sync".
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename, dirname, extname } from 'node:path';
import { deployDirectory, type DeployResult } from './deploy.ts';

// ── Public types ─────────────────────────────────────────────────────────────

export type DropAppInput =
  | { html: string; title?: string }
  | { path: string; title?: string }
  | { files: Record<string, string | Uint8Array>; title?: string };

export interface DropAppResult {
  title: string;
  url: string;
  claimUrl?: string;
  expiresAt?: string;
  warnings?: string[];
}

export class DropAppError extends Error {
  code: string;
  reason?: string;

  constructor(code: string, message: string, reason?: string) {
    super(message);
    this.name = 'DropAppError';
    this.code = code;
    this.reason = reason;
  }
}

// ── Injectable deploy fn type ─────────────────────────────────────────────────

type DeployImpl = (opts: { directory: string; trial: true }) => Promise<DeployResult>;

export interface DropAppOptions {
  apiUrl?: string;
  /** Inject a fake deployImpl in tests — avoids network + real packaging. */
  deployImpl?: DeployImpl;
}

// ── Path-safety helpers ───────────────────────────────────────────────────────

/**
 * Validate a files-map key.
 * Rejects: `..` traversal segments, backslashes, drive-absolute paths.
 * Returns a normalised POSIX-style relative path (leading slash stripped).
 */
function validateFilesKey(key: string): string {
  // Reject backslashes (Windows separator)
  if (key.includes('\\')) {
    throw new DropAppError('unsafe_path', `File path must use forward slashes: "${key}"`);
  }
  // Reject drive-absolute (C:/ etc.)
  if (/^[A-Za-z]:/.test(key)) {
    throw new DropAppError('unsafe_path', `Absolute drive paths not allowed: "${key}"`);
  }
  // Strip leading slash so paths are relative to the temp dir
  const rel = key.startsWith('/') ? key.slice(1) : key;
  // Reject any `..` segment
  const segments = rel.split('/');
  if (segments.some((s) => s === '..')) {
    throw new DropAppError('unsafe_path', `Path traversal not allowed: "${key}"`);
  }
  return rel;
}

/**
 * If the files map has exactly one .html/.htm file at the root and no
 * index.html, rename it to index.html.
 */
function normaliseFilesMap(
  files: Record<string, string | Uint8Array>,
): Record<string, string | Uint8Array> {
  const keys = Object.keys(files);

  // Check for duplicates after normalisation
  const normalised = keys.map((k) => validateFilesKey(k));
  const seen = new Set<string>();
  for (const n of normalised) {
    if (seen.has(n)) throw new DropAppError('duplicate_path', `Duplicate file path: "${n}"`);
    seen.add(n);
  }

  const hasIndexHtml = normalised.some((n) => n === 'index.html');
  if (hasIndexHtml) {
    // Re-key with validated paths
    const out: Record<string, string | Uint8Array> = {};
    for (let i = 0; i < keys.length; i++) {
      const normKey = normalised[i]!;
      const origKey = keys[i]!;
      out[normKey] = files[origKey]!;
    }
    return out;
  }

  // Look for a lone root-level .html/.htm file → alias as index.html
  const rootHtmlKeys = normalised.filter((n) => {
    const ext = extname(n).toLowerCase();
    return (ext === '.html' || ext === '.htm') && !n.includes('/');
  });

  if (rootHtmlKeys.length === 1) {
    const out: Record<string, string | Uint8Array> = {};
    for (let i = 0; i < keys.length; i++) {
      const normKey = normalised[i]!;
      const origKey = keys[i]!;
      const key = normKey === rootHtmlKeys[0] ? 'index.html' : normKey;
      out[key] = files[origKey]!;
    }
    return out;
  }

  throw new DropAppError(
    'no_entry',
    'Your app needs an index.html at the root. Add one and try again.',
  );
}

// ── Error mapping ─────────────────────────────────────────────────────────────

function mapDeployError(result: DeployResult): DropAppError {
  const code = result.error ?? 'drop_failed';

  if (code === 'trial_rate_limit' || code === 'rate_limited' || code === 'rate_limit') {
    return new DropAppError(
      'rate_limited',
      "You've dropped a few apps recently — try again shortly.",
      result.error,
    );
  }

  if (code === 'zip_too_large') {
    return new DropAppError(
      'zip_too_large',
      'That app is too big to drop (50 MB max).',
      result.error,
    );
  }

  // deploy_failed with a detail in the error string (e.g. "No root index.html")
  if (code.startsWith('deploy_failed') || code === 'deploy_failed') {
    return new DropAppError('drop_failed', `Couldn't make it live: ${code}`, code);
  }

  return new DropAppError('drop_failed', `Couldn't go live: ${code}`);
}

// ── Core function ─────────────────────────────────────────────────────────────

export async function dropApp(
  input: DropAppInput,
  opts: DropAppOptions = {},
): Promise<DropAppResult> {
  const apiUrl = opts.apiUrl ?? process.env.SHIPPIE_API_URL ?? 'https://shippie.app';

  const deploy: DeployImpl =
    opts.deployImpl ??
    ((deployOpts) => deployDirectory({ apiUrl, token: null }, deployOpts));

  // ── Determine title ──────────────────────────────────────────────────────
  let derivedTitle: string;
  if ('title' in input && input.title) {
    derivedTitle = input.title;
  } else if ('path' in input) {
    derivedTitle = basename((input as { path: string }).path) || 'Untitled app';
  } else {
    derivedTitle = 'Untitled app';
  }

  // ── Dispatch by input shape ───────────────────────────────────────────────

  if ('path' in input) {
    // Direct path — hand straight to deployDirectory
    const result = await deploy({ directory: (input as { path: string }).path, trial: true });
    return mapResult(result, derivedTitle);
  }

  if ('html' in input) {
    // Write a single index.html to a temp dir
    const tmpDir = mkdtempSync(join(tmpdir(), 'shippie-drop-'));
    try {
      writeFileSync(join(tmpDir, 'index.html'), (input as { html: string }).html);
      const result = await deploy({ directory: tmpDir, trial: true });
      return mapResult(result, derivedTitle);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // files map
  const filesInput = input as { files: Record<string, string | Uint8Array>; title?: string };
  const normFiles = normaliseFilesMap(filesInput.files);

  const tmpDir = mkdtempSync(join(tmpdir(), 'shippie-drop-'));
  try {
    for (const [relPath, content] of Object.entries(normFiles)) {
      const abs = join(tmpDir, relPath);
      mkdirSync(dirname(abs), { recursive: true });
      if (typeof content === 'string') {
        writeFileSync(abs, content, 'utf8');
      } else {
        writeFileSync(abs, content);
      }
    }
    const result = await deploy({ directory: tmpDir, trial: true });
    return mapResult(result, derivedTitle);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ── Result mapping ────────────────────────────────────────────────────────────

function mapResult(result: DeployResult, title: string): DropAppResult {
  if (!result.ok) throw mapDeployError(result);

  if (!result.liveUrl) {
    throw new DropAppError('drop_failed', "Couldn't go live — no URL returned.");
  }

  return {
    title,
    url: result.liveUrl,
    claimUrl: result.claimUrl,
    expiresAt: result.expiresAt,
    warnings: [
      'Live for 24h — claim to keep it.',
      'Saved data stays on this device.',
    ],
  };
}
