#!/usr/bin/env node
/**
 * Token-consistency linter.
 *
 * PRIMARY CHECK (hard failure):
 *   Every var(--name) reference that has NO inline fallback AND is NOT
 *   declared in the global token files (tokens.css, fonts.css) AND is NOT
 *   declared locally in the same file (as a CSS property OR a Svelte
 *   style:--name= binding) is a VIOLATION.
 *
 *   This is exactly the --text-primary bug class: referenced, undeclared,
 *   no fallback → silent no-op at runtime.
 *
 * SECONDARY CHECK (curated denylist, hard failure):
 *   Bare hex literals that are known off-palette values, appearing outside
 *   a var(--token, #fallback) context. Only a small curated set to avoid
 *   the 697-false-positive trap. The broad pattern `color: #hex` is NOT
 *   flagged because most hex in the tree is legitimate bare-value or
 *   fallback usage.
 *
 * EXIT CODE: 0 = clean, non-zero = violations found.
 *
 * Run:
 *   node apps/platform/scripts/check-tokens.mjs
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// HERE is apps/platform/scripts — three levels down from the repo root.
const ROOT = join(HERE, '..', '..', '..');
const SRC = join(ROOT, 'apps/platform/src');
const STYLES_DIR = join(ROOT, 'apps/platform/src/lib/styles');

// ── Global token files ────────────────────────────────────────────────────────
const GLOBAL_TOKEN_FILES = [
  join(STYLES_DIR, 'tokens.css'),
  join(STYLES_DIR, 'fonts.css'),
];

// ── Curated off-palette hex denylist ─────────────────────────────────────────
// Only values we know are wrong — generic web colours that should never
// appear as bare literals outside a var(--token, #fallback) context.
// Keep this list small and false-positive-free.
// Only genuine off-palette "smells" — pure RGB primaries and the specific
// generic web-green we removed. Deliberately NOT including #ffffff/#000000:
// white/black appear legitimately in SVG attrs, masks, and shadows, and a
// hard CI failure on them would be a false-positive machine. The high-value
// guard here is the undefined-token check above, not the hex denylist.
const DENYLIST_HEX = new Set([
  '#0000ff',
  '#ff0000',
  '#00ff00',
  '#87d98f', // generic web-green removed in Phase 2
]);

// ── File walker ───────────────────────────────────────────────────────────────
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      out.push(...(await walk(path)));
    } else if (entry.name.endsWith('.svelte') || entry.name.endsWith('.css')) {
      out.push(path);
    }
  }
  return out;
}

// ── Collect declared tokens from a CSS/Svelte file ───────────────────────────
/**
 * Returns a Set of token names (without --) declared in the file.
 * Covers:
 *   - CSS custom property declarations:  --name: value;  (inside any rule)
 *   - Svelte inline style bindings:      style:--name={...}
 *   - Svelte style attribute fragments:  style="--name: ..."
 */
function collectDeclaredTokens(text) {
  const names = new Set();

  // CSS property declarations: --name:
  const cssPropRe = /--([a-zA-Z0-9_-]+)\s*:/g;
  let m;
  while ((m = cssPropRe.exec(text)) !== null) {
    names.add(m[1]);
  }

  // Svelte style: binding:  style:--name=
  const svelteBindRe = /style:--([a-zA-Z0-9_-]+)\s*=/g;
  while ((m = svelteBindRe.exec(text)) !== null) {
    names.add(m[1]);
  }

  // Svelte style attribute string:  style="... --name: ..."
  // (also catches template-literal / curly-expression style attrs)
  const svelteStyleAttrRe = /style[=:][^>]*--([a-zA-Z0-9_-]+)\s*[=:]/g;
  while ((m = svelteStyleAttrRe.exec(text)) !== null) {
    names.add(m[1]);
  }

  return names;
}

// ── Check if a var() usage has an inline fallback ─────────────────────────────
/**
 * Given the full file text and the position just after "var(--name",
 * returns true if the next non-whitespace character starts a fallback
 * (i.e. a comma follows before the closing paren at the same nesting level).
 */
function hasInlineFallback(text, afterNamePos) {
  let depth = 1; // we are inside the outer var( already
  for (let i = afterNamePos; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') { depth++; continue; }
    if (ch === ')') {
      depth--;
      if (depth === 0) return false; // closed without a comma
      continue;
    }
    if (ch === ',' && depth === 1) return true; // top-level comma = fallback
  }
  return false;
}

// ── Collect var(--name) references without inline fallback ───────────────────
function collectUnfallbackedRefs(text) {
  const refs = []; // { name, line }
  const varRe = /var\(--([a-zA-Z0-9_-]+)/g;
  let m;
  while ((m = varRe.exec(text)) !== null) {
    const name = m[1];
    const afterName = m.index + m[0].length;
    if (!hasInlineFallback(text, afterName)) {
      // Calculate line number
      let line = 1;
      for (let i = 0; i < m.index; i++) {
        if (text[i] === '\n') line++;
      }
      refs.push({ name, line });
    }
  }
  return refs;
}

// ── Bare hex denylist scan ────────────────────────────────────────────────────
/**
 * Scan for denylist hex values that appear OUTSIDE a var(--token, #hex)
 * fallback context.
 *
 * Strategy: strip all var(...) expressions from the text first, then look
 * for the denylist values. This avoids flagging legitimate fallbacks.
 */
function collectDenylistHex(text) {
  // Remove all var(--...) spans (including nested) so fallbacks are excluded.
  // Simple approach: replace content of var(...) blocks with spaces, iteratively
  // until no more var( remain (handles nesting).
  let stripped = text;
  let prev = '';
  while (prev !== stripped) {
    prev = stripped;
    stripped = stripped.replace(/var\((?:[^)(]|\([^)]*\))*\)/g, (match) =>
      ' '.repeat(match.length),
    );
  }

  // Also strip /* comments */ and // line comments to reduce noise.
  stripped = stripped.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
  stripped = stripped.replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));

  const findings = [];
  for (const hex of DENYLIST_HEX) {
    const re = new RegExp(hex.replace('#', '#'), 'gi');
    let m;
    while ((m = re.exec(stripped)) !== null) {
      // Make sure it's a hex colour context (preceded by : or by another color
      // function separator), not part of a longer word or comment.
      const before = stripped.slice(Math.max(0, m.index - 5), m.index);
      if (!/[\w-]$/.test(before)) {
        let line = 1;
        for (let i = 0; i < m.index; i++) {
          if (text[i] === '\n') line++;
        }
        findings.push({ hex: m[0], line });
      }
    }
  }
  return findings;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  // 1. Collect global token names.
  const globalTokens = new Set();
  for (const tokenFile of GLOBAL_TOKEN_FILES) {
    const text = await readFile(tokenFile, 'utf8');
    for (const name of collectDeclaredTokens(text)) {
      globalTokens.add(name);
    }
  }

  // 2. Walk all source files.
  const files = await walk(SRC);
  const violations = [];

  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const rel = relative(ROOT, file);

    // Collect local declarations for this file.
    const localTokens = collectDeclaredTokens(text);

    // PRIMARY: undefined-token check.
    const unfallbackedRefs = collectUnfallbackedRefs(text);
    for (const { name, line } of unfallbackedRefs) {
      if (!globalTokens.has(name) && !localTokens.has(name)) {
        violations.push({
          kind: 'undefined-token',
          file: rel,
          line,
          message: `var(--${name}) is referenced without fallback and never declared`,
        });
      }
    }

    // SECONDARY: denylist hex check.
    const hexFindings = collectDenylistHex(text);
    for (const { hex, line } of hexFindings) {
      violations.push({
        kind: 'off-palette-hex',
        file: rel,
        line,
        message: `bare off-palette hex literal ${hex} (use a design token instead)`,
      });
    }
  }

  // 3. Report.
  if (violations.length === 0) {
    console.log('[tokens:check] ✓ no violations found');
    process.exit(0);
  }

  console.error(`[tokens:check] ${violations.length} violation(s) found:\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line} — ${v.message}`);
  }
  process.exit(1);
}

main().catch((err) => {
  console.error('[tokens:check] fatal error:', err);
  process.exit(2);
});
