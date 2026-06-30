#!/usr/bin/env bun
/**
 * Public-identity audit — a repeatable guard that the public release stays
 * anonymous and free of personal/private identifiers.
 *
 * It reuses the exact exclude + sanitize + scan rules from
 * `prepare-public-mirror.mjs`, so the "allowlist of reviewed exceptions" is not
 * a second list to drift — it IS the mirror's behaviour:
 *
 *   - Files the public mirror excludes (internal docs, agent handoffs, private
 *     outreach migrations) are not checked.
 *   - Identifiers the mirror rewrites (functional repo URLs, applied-migration
 *     seed data) are sanitized in-memory first, so they pass — that rewrite is
 *     the audited compatibility exception.
 *   - Anything that still trips a RISKY pattern after sanitization is a real new
 *     leak and FAILS the build.
 *
 * It also reports a non-failing WARN tier for dual-use terms (Codex, Claude,
 * worktree) that legitimately name an in-app feature, an MCP client, or a git
 * concept — these can't be auto-failed without false positives, so they are
 * surfaced for human review (the reviewed-allowlist half of the guard).
 *
 *   bun scripts/audit-public-identity.mjs          # fail on leaks
 *   bun scripts/audit-public-identity.mjs --warn   # also print the WARN review list
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT,
  run,
  normalize,
  shouldExclude,
  isTextFile,
  sanitizeText,
  RISKY_PATTERNS,
} from './prepare-public-mirror.mjs';

// Dual-use: real public meaning AND possible internal-chatter meaning. Never
// auto-failed — reviewed by eye via the WARN tier.
const DUAL_USE = [/\bCodex\b/, /\bClaude\b/, /worktree/i];

const showWarn = process.argv.includes('--warn');

function trackedFiles() {
  return run('git', ['ls-files', '-z'], { encoding: 'buffer' })
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

const failFindings = [];
const warnFindings = [];

for (const file of trackedFiles()) {
  const normalized = normalize(file);
  if (shouldExclude(normalized)) continue;

  let buffer;
  try {
    buffer = readFileSync(join(ROOT, file));
  } catch {
    continue; // submodule / gone
  }
  if (!isTextFile(file, buffer)) continue;

  const raw = buffer.toString('utf8');
  const sanitized = sanitizeText(raw);

  for (const pattern of RISKY_PATTERNS) {
    if (pattern.test(sanitized)) {
      failFindings.push({ file: normalized, pattern: String(pattern) });
      break;
    }
  }

  for (const pattern of DUAL_USE) {
    if (pattern.test(raw)) {
      warnFindings.push({ file: normalized, pattern: String(pattern) });
      break;
    }
  }
}

if (warnFindings.length > 0 && showWarn) {
  console.log(`[public-audit] WARN — ${warnFindings.length} file(s) contain dual-use terms (review by eye):`);
  for (const f of warnFindings) console.log(`  - ${f.file}: ${f.pattern}`);
  console.log('');
}

if (failFindings.length > 0) {
  console.error(`[public-audit] FAIL — ${failFindings.length} file(s) leak personal/private identifiers that the mirror does not rewrite:`);
  for (const f of failFindings.slice(0, 60)) console.error(`  - ${f.file}: ${f.pattern}`);
  console.error('\nFix the source, add a mirror REPLACEMENT, or exclude the file in prepare-public-mirror.mjs.');
  process.exit(1);
}

console.log(
  `[public-audit] OK — no personal/private identifiers leak into the public release` +
    (warnFindings.length ? ` (${warnFindings.length} dual-use file(s) flagged for review; run with --warn to list)` : '') +
    '.',
);
