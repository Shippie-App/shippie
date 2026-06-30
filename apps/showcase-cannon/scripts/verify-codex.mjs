#!/usr/bin/env node
/**
 * verify-codex — derives each codex entry's verification block (spec §4.1).
 * Reads src/season/codex.source.json + src/season/verify/<id>.json artifacts,
 * runs the deterministic checks, and writes src/season/codex.json with derived
 * verification. Exits non-zero if ANY entry is not 'verified' (the gate).
 *
 *   bun scripts/verify-codex.mjs            # build + gate
 *   bun scripts/verify-codex.mjs --check    # gate only, no write (CI)
 *
 * Run with bun (not node): it transpiles the .ts check-library import.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCodexChecks, contentHash } from '../src/lib/codex-checks.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const seasonDir = path.join(here, '../src/season');
const SRC = path.join(seasonDir, 'codex.source.json');
const OUT = path.join(seasonDir, 'codex.json');
const VERIFY = path.join(seasonDir, 'verify');

const CONFIRM_MIN = 2; // ≥2-of-3 confirm, zero hard refutes
const STAMP = process.env.CODEX_STAMP || new Date().toISOString();

export function deriveVerification(entry, players, artifacts, feed) {
  const hash = contentHash(entry);
  const checks = [{ kind: 'schema', status: 'pass' }];

  // Deterministic checks for THIS entry, but graph needs the full feed for
  // cross-link resolution — without it every inter-entry link reads dangling.
  const checkFeed = feed ?? { entries: [entry], redirects: {} };
  const det = runCodexChecks(checkFeed, players).filter((f) => f.entryId === entry.id);
  checks.push({ kind: 'graph', status: det.some((f) => f.check === 'graph') ? 'fail' : 'pass' });
  checks.push({ kind: 'temporal', status: det.some((f) => f.check === 'temporal') ? 'fail' : 'pass' });
  checks.push({ kind: 'claim-backing', status: det.some((f) => f.check === 'claim-backing') ? 'fail' : 'pass' });

  // adversarial fact-check artifacts, only those matching THIS content hash
  const fresh = artifacts.filter((a) => a.entryId === entry.id && a.contentHash === hash);
  const confirms = fresh.filter((a) => a.verdict === 'confirm').length;
  const refutes = fresh.filter((a) => a.verdict === 'refute').length;
  const factPass = confirms >= CONFIRM_MIN && refutes === 0;
  checks.push({
    kind: 'fact-checker',
    status: factPass ? 'pass' : 'fail',
    artifact: `verify/${entry.id.replace(/:/g, '-')}.json`,
  });

  const allPass = checks.every((c) => c.status === 'pass');
  const sources = new Set(entry.claims.flatMap((c) => c.sources)).size;
  return {
    status: allPass ? 'verified' : 'failed',
    contentHash: hash,
    verifiedAt: allPass ? STAMP : undefined,
    sources,
    checks,
  };
}

function main() {
  const feed = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  let players = [];
  try {
    const squad = JSON.parse(fs.readFileSync(path.join(seasonDir, 'squad.json'), 'utf8'));
    players = squad.players.map((p) => ({ id: p.id, personId: p.personId }));
  } catch {
    /* squad personId added in T6; tolerate absence */
  }
  const artifacts = fs.existsSync(VERIFY)
    ? fs
        .readdirSync(VERIFY)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(fs.readFileSync(path.join(VERIFY, f), 'utf8')))
    : [];

  // Derive each entry's verdict with the FULL feed in scope (graph resolution).
  const out = {
    ...feed,
    entries: feed.entries.map((e) => ({ ...e, verification: deriveVerification(e, players, artifacts, feed) })),
  };

  const failed = out.entries.filter((e) => e.verification.status !== 'verified');
  if (process.argv.includes('--check')) {
    if (failed.length) {
      console.error('verify-codex: FAILED', failed.map((e) => e.id));
      process.exit(1);
    }
    console.log(`verify-codex: ${out.entries.length} entries verified`);
    return;
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`verify-codex: wrote codex.json (${out.entries.length} entries, ${failed.length} unverified)`);
  if (failed.length) {
    console.error('UNVERIFIED:', failed.map((e) => e.id));
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
