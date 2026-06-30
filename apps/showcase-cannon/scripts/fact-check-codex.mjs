#!/usr/bin/env node
/**
 * fact-check-codex — assembles the adversarial fact-check artifacts (spec §4.2)
 * from independent verifier verdict files into per-(entry,checker) artifacts in
 * src/season/verify/. Each artifact is stamped with the entry's CURRENT content
 * hash, so verify-codex only counts a verdict that matches the exact content the
 * checker judged (a later edit invalidates it). Run with bun.
 *
 * Independence (spec §4.2): each verdict file is produced by a separate agent,
 * isolated context, distinct model tier where available, prompted to refute.
 * This script never invents a verdict — it only transcribes what the checkers
 * returned. Verdict files map { "<entryId>": { verdict, claimsRefuted, notes } }.
 *
 *   bun scripts/fact-check-codex.mjs <checkerName>=<verdictFile> ...
 *
 * A verdict that names only a subset of entries applies to that subset (used to
 * re-verify a single edited entry without re-judging the whole corpus).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentHash } from '../src/lib/codex-checks.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const seasonDir = path.join(here, '../src/season');
const VERIFY = path.join(seasonDir, 'verify');

const inputs = process.argv.slice(2).map((a) => {
  const [model, file] = a.split('=');
  return { model, file };
});
if (inputs.length === 0) {
  console.error('usage: bun scripts/fact-check-codex.mjs <model>=<verdictFile> ...');
  process.exit(1);
}

const feed = JSON.parse(fs.readFileSync(path.join(seasonDir, 'codex.source.json'), 'utf8'));
const hashById = new Map(feed.entries.map((e) => [e.id, contentHash(e)]));

fs.mkdirSync(VERIFY, { recursive: true });
// Clear stale artifacts so a rebuild reflects exactly the current verdicts.
for (const f of fs.readdirSync(VERIFY).filter((f) => f.endsWith('.json'))) fs.rmSync(path.join(VERIFY, f));

let written = 0;
for (const { model, file } of inputs) {
  const verdicts = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [entryId, v] of Object.entries(verdicts)) {
    const hash = hashById.get(entryId);
    if (!hash) {
      console.warn(`skip: ${entryId} not in codex.source.json`);
      continue;
    }
    const artifact = {
      entryId,
      contentHash: hash,
      model,
      verdict: v.verdict,
      claimsRefuted: v.claimsRefuted ?? [],
      notes: v.notes ?? '',
      at: process.env.CODEX_STAMP || new Date().toISOString(),
    };
    const slug = `${entryId.replace(/:/g, '-')}-${model}.json`;
    fs.writeFileSync(path.join(VERIFY, slug), JSON.stringify(artifact, null, 2) + '\n');
    written++;
  }
}
console.log(`fact-check-codex: wrote ${written} artifacts to verify/`);
