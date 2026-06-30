#!/usr/bin/env bun
/**
 * claims-audit — a dependency-free lint over Shippie's public claim surfaces.
 *
 * Privacy and security claims must be EXACTLY true and traceable to a proof.
 * This script scans a fixed set of claim surfaces for a controlled vocabulary
 * of load-bearing phrases ("cannot read", "end-to-end", "sealed", ...). For
 * each occurrence it requires a nearby machine-readable verification tag inside
 * an HTML or JS comment, e.g.
 *
 *   <!-- claim:sealed-zk verified-by:prove-sealed-drop -->
 *   // claim:shareable-public
 *
 * "Nearby" means the same line or within TAG_WINDOW lines above/below — close
 * enough that the tag and the sentence travel together in a diff.
 *
 * It prints a CSV-ish report (file:line -> claim -> tagged yes/no) and exits 1
 * if any controlled claim is untagged, so an untraceable claim fails the build.
 *
 * Paths are resolved relative to the repo root so the script can run from
 * apps/platform (its npm-script home) while still auditing root docs/ files.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const HERE = dirname(new URL(import.meta.url).pathname);
// scripts/ -> apps/platform -> apps -> <repo root>
const REPO_ROOT = resolve(HERE, '../../..');

/** Files that make public privacy/security claims. */
const SURFACES = [
  'docs/WHITEPAPER.md',
  'apps/platform/src/routes/docs/[slug]/+page.server.ts',
  'apps/platform/src/routes/docs/+page.svelte',
  'apps/platform/src/routes/why/+page.svelte',
  'SECURITY.md',
];

/**
 * Controlled claim vocabulary. Each phrase is matched case-insensitively as a
 * substring. Any line containing one of these must carry a nearby claim tag.
 */
const CLAIM_PHRASES = [
  'cannot read',
  "can't read",
  'end-to-end',
  'zero-knowledge',
  'sealed',
  'stays on your device',
  "we don't store",
  'never see',
];

/** How many lines above/below a claim line a tag may live and still count. */
const TAG_WINDOW = 3;

/** Matches a claim tag in either an HTML comment or a JS line comment. */
const TAG_RE = /(?:<!--|\/\/)\s*claim:[\w-]+/;

const phraseRe = new RegExp(
  CLAIM_PHRASES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'i',
);

const rows = [];
let untagged = 0;
let scannedFiles = 0;

for (const rel of SURFACES) {
  const abs = resolve(REPO_ROOT, rel);
  if (!existsSync(abs)) {
    console.error(`[claims-audit] MISSING surface: ${rel}`);
    untagged += 1; // a missing surface is a failure: claims can't be audited
    continue;
  }
  scannedFiles += 1;
  const lines = readFileSync(abs, 'utf-8').split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // A line that is itself only a tag is not a claim line.
    const match = line.match(phraseRe);
    if (!match) continue;
    // Skip the phrase if this very line is a claim-tag comment (avoid the tag's
    // own text — e.g. "claim:sealed-zk" contains "sealed" — counting as a claim).
    const beforeMatch = line.slice(0, match.index);
    if (/(?:<!--|\/\/)\s*claim:/.test(beforeMatch)) continue;

    const lo = Math.max(0, i - TAG_WINDOW);
    const hi = Math.min(lines.length - 1, i + TAG_WINDOW);
    let tagged = false;
    for (let j = lo; j <= hi; j++) {
      if (TAG_RE.test(lines[j])) {
        tagged = true;
        break;
      }
    }
    if (!tagged) untagged += 1;
    rows.push({
      file: rel,
      line: i + 1,
      claim: match[0].toLowerCase(),
      tagged: tagged ? 'yes' : 'no',
    });
  }
}

console.log('file:line,claim,tagged');
for (const r of rows) {
  console.log(`${r.file}:${r.line},${r.claim},${r.tagged}`);
}
console.log(
  `\n[claims-audit] ${scannedFiles}/${SURFACES.length} surfaces scanned, ${rows.length} controlled claims, ${untagged} untagged.`,
);

if (untagged > 0) {
  console.error(
    `[claims-audit] FAIL: ${untagged} controlled claim(s) lack a nearby verification tag (e.g. "<!-- claim:sealed-zk verified-by:prove-sealed-drop -->").`,
  );
  process.exit(1);
}

console.log('[claims-audit] OK: every controlled claim is tagged.');
