import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { globSync } from 'node:fs';

/**
 * Lumen cascade guardrail (spec §3 / plan Task 14).
 *
 * Scans screen files (routes + container) and checks that their <style>
 * blocks contain no raw design values that should come from the Lumen token
 * cascade instead.
 *
 * Four bypass violations are detected:
 *   1. Literal hex colors (#rgb / #rrggbb) — use var(--lumen-*) tokens.
 *   2. border-radius: 0 — use var(--lumen-r-sm) or a named radius token.
 *   3. raw font-family: whose value is not var(--… — use --lumen-serif/ui/mono.
 *   4. background: var(--text) — the "cream pill" anti-pattern (§8.2).
 *
 * WARN mode: currently collects offenders and console.warns a readable list,
 * then asserts true so the build stays green while ~240 screens are
 * un-migrated (Phase B).
 *
 * // TODO(phase-b): flip the final assertion to:
 * //   expect(offenders).toEqual([]);
 * // once Phase B screen migration is complete.
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const root = fileURLToPath(new URL('../../../../..', import.meta.url));

/** Extract the raw text of every <style>…</style> block in a Svelte file. */
function extractStyleBlocks(source: string): string {
  // Defensive: returns '' for files with no <style> block.
  const blocks: string[] = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    blocks.push(m[1]);
  }
  return blocks.join('\n');
}

// ---------------------------------------------------------------------------
// Exclusions
// ---------------------------------------------------------------------------

/**
 * Files in this set are temporarily exempted from the guardrail — they are
 * the known Phase-B migration backlog. Add entries here only while actively
 * tracking them for migration; remove when migrated.
 *
 * Format: repo-relative path from apps/platform/ (e.g. "src/routes/dock/+page.svelte")
 */
const EXCEPTIONS = new Set<string>([
  // Migration backlog — populated by Phase B.
  // Example entry (remove once migrated):
  // 'src/routes/dock/+page.svelte',
]);

// ---------------------------------------------------------------------------
// Violation detectors
// ---------------------------------------------------------------------------

/**
 * Detects literal hex colors in CSS — #abc or #aabbcc.
 * Strips url(…) / data-URIs first to avoid false positives on SVG data-URIs,
 * icon hrefs, or background-image strings.
 */
const HEX_RE = /(?<![0-9a-fA-F])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?![0-9a-fA-F])/;

function hasHexColor(style: string): boolean {
  // Remove url(…) spans (covers data: URIs, SVG hrefs, gradient image refs)
  const cleaned = style.replace(/url\([^)]*\)/g, 'url()');
  return HEX_RE.test(cleaned);
}

/**
 * Detects `border-radius: 0` (zero reset).
 * A specific radius like `border-radius: 0 4px` is not flagged — only bare zero.
 * Matches optional whitespace around the colon and after the zero.
 */
const RADIUS_ZERO_RE = /border-radius\s*:\s*0\s*(?:;|\/\*|$)/m;

function hasBorderRadiusZero(style: string): boolean {
  return RADIUS_ZERO_RE.test(style);
}

/**
 * Detects a raw font-family declaration whose value does not start with var(--.
 * CSS-global keywords (inherit / initial / unset / revert / normal) are allowed —
 * they propagate from the cascade rather than naming a typeface directly.
 */
const FONT_FAMILY_VAL_RE = /font-family\s*:\s*([^;{]+)/gm;
const CSS_KEYWORD_RE = /^(inherit|initial|unset|revert|normal)\s*$/i;

function hasRawFontFamily(style: string): boolean {
  let m: RegExpExecArray | null;
  while ((m = FONT_FAMILY_VAL_RE.exec(style)) !== null) {
    const val = m[1].trim();
    if (val && !val.startsWith('var(--') && !CSS_KEYWORD_RE.test(val)) {
      return true;
    }
  }
  return false;
}

/**
 * Detects the "cream pill" anti-pattern: `background: var(--text)`.
 * The --text token holds ink-on-dark text colour; using it as a background
 * creates an illegible cream-pill against dark surfaces (§8.2).
 */
const CREAM_PILL_RE = /background\s*:\s*var\(--text\)/;

function hasCreamPill(style: string): boolean {
  return CREAM_PILL_RE.test(style);
}

// ---------------------------------------------------------------------------
// File scan
// ---------------------------------------------------------------------------

interface Offender {
  file: string;
  violations: string[];
}

function scanFiles(): Offender[] {
  const routeFiles = globSync('src/routes/**/*.svelte', { cwd: root + '/apps/platform' });
  const containerFiles = globSync('src/lib/container/**/*.svelte', { cwd: root + '/apps/platform' });
  const allFiles = [...routeFiles, ...containerFiles];

  const offenders: Offender[] = [];

  for (const relPath of allFiles.sort()) {
    // --- Exclusions ---
    // Primitives live here; they are the source of truth, not subject to this lint.
    if (relPath.startsWith('src/lib/components/ui/')) continue;
    // Sandboxed / system routes not authored by screens.
    if (relPath.includes('src/routes/safe/')) continue;
    if (relPath.includes('src/routes/dev/')) continue;
    // Generated content.
    if (relPath.includes('_generated')) continue;
    if (relPath.includes('__shippie-run')) continue;
    // Per-file exceptions (migration backlog).
    if (EXCEPTIONS.has(relPath)) continue;

    const absPath = `${root}/apps/platform/${relPath}`;
    const source = readFileSync(absPath, 'utf8');
    const style = extractStyleBlocks(source);

    // Files with no <style> block are trivially compliant.
    if (!style.trim()) continue;

    const violations: string[] = [];
    if (hasHexColor(style)) violations.push('hex color (use var(--lumen-*) token)');
    if (hasBorderRadiusZero(style)) violations.push('border-radius: 0 (use var(--lumen-r-*) token)');
    if (hasRawFontFamily(style)) violations.push('raw font-family (use var(--lumen-serif/ui/mono))');
    if (hasCreamPill(style)) violations.push('background: var(--text) cream-pill anti-pattern');

    if (violations.length > 0) {
      offenders.push({ file: relPath, violations });
    }
  }

  return offenders;
}

// ---------------------------------------------------------------------------
// Test
// ---------------------------------------------------------------------------

describe('Lumen cascade guardrail — bypass lint (WARN mode)', () => {
  test('no screen reaches past the Lumen token cascade (warn mode; fails in Phase B)', () => {
    const offenders = scanFiles();

    if (offenders.length > 0) {
      const lines = offenders.map(
        ({ file, violations }) =>
          `  ${file}\n${violations.map((v) => `    • ${v}`).join('\n')}`
      );
      console.warn(
        [
          '',
          `⚠  Lumen guardrail: ${offenders.length} file(s) with raw design values (Phase B migration backlog).`,
          ...lines,
          `   Total offender files: ${offenders.length}`,
          '   These must be migrated to var(--lumen-*) tokens before Phase B flips this test to failing.',
          '',
        ].join('\n')
      );
    }

    // WARN mode: the test always passes during Phase A / B migration.
    // TODO(phase-b): flip this to:
    //   expect(offenders).toEqual([]);
    expect(true).toBe(true);
  });
});
