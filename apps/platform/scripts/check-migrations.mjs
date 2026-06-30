#!/usr/bin/env bun
/**
 * Migration-number discipline.
 *
 * Wrangler's D1 migration runner applies files in filename order and tracks
 * applied migrations BY FILENAME in the `d1_migrations` table. Two files that
 * share a numeric prefix (e.g. `0039_seed_golazo_showcase.sql` and
 * `0039_seed_reserved_slugs.sql`) therefore both apply and are both tracked.
 * It works, but the sequence becomes ambiguous and the next author is more
 * likely to collide again.
 *
 * This script fails CI on any NEW duplicate number, while grandfathering the
 * handful that are already applied in production. We deliberately do not
 * renumber the grandfathered files: renaming an applied migration changes its
 * filename, so Wrangler would treat it as a fresh migration and re-run it.
 *
 * Also exports `nextMigrationNumber()` so scaffolds can allocate from the same
 * source of truth that CI enforces.
 *
 *   bun scripts/check-migrations.mjs          # check
 *   bun scripts/check-migrations.mjs --next   # print the next free number
 */
import { readdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DRIZZLE_DIR = resolve(__dirname, '..', 'drizzle');
const SAFETY_METADATA_START = '0117';
const MIGRATION_PHASES = new Set(['expand', 'backfill', 'contract']);

/**
 * Numbers known to be duplicated AND already applied to production D1.
 * Grandfathered so CI stays green; renaming them would make Wrangler re-run
 * them. New duplicates are still rejected. If production D1 is ever reset
 * from scratch, consolidate these only after verifying `d1_migrations`.
 */
const GRANDFATHERED_DUPLICATES = new Set([
  '0012', '0038', '0039', '0066', '0067', '0068', '0070',
  // 0105-0109: the legacy outreach migration stream landed on main numbered
  // against the already-applied vault/fermentation/ai stream (both sets are live
  // in prod). Renumbering applied files would make Wrangler re-run them, so they
  // are grandfathered as-is. (0110 was de-duplicated by renumbering the new
  // Phase 1 file to 0111.)
  '0105', '0106', '0107', '0108', '0109',
]);

/** All `NNNN_*.sql` migrations, grouped by their numeric prefix. */
export function migrationsByNumber(dir = DRIZZLE_DIR) {
  const byNumber = new Map();
  for (const name of readdirSync(dir)) {
    const m = /^(\d{4})_.*\.sql$/.exec(name);
    if (!m) continue;
    const num = m[1];
    if (!byNumber.has(num)) byNumber.set(num, []);
    byNumber.get(num).push(name);
  }
  return byNumber;
}

/** Duplicate numbers that are not grandfathered. */
export function offendingDuplicates(dir = DRIZZLE_DIR) {
  const out = [];
  for (const [num, files] of migrationsByNumber(dir)) {
    if (files.length > 1 && !GRANDFATHERED_DUPLICATES.has(num)) {
      out.push({ num, files: files.sort() });
    }
  }
  return out.sort((a, b) => (a.num < b.num ? -1 : 1));
}

/** The next free zero-padded migration number, using max + 1. */
export function nextMigrationNumber(dir = DRIZZLE_DIR) {
  let max = 0;
  for (const num of migrationsByNumber(dir).keys()) max = Math.max(max, Number(num));
  return String(max + 1).padStart(4, '0');
}

export function parseMigrationSafetyMetadata(sql) {
  const metadata = {};
  for (const line of sql.split(/\r?\n/)) {
    const match = /^\s*--\s*shippie:migration\s+(.+)$/.exec(line);
    if (!match) continue;
    const fields = match[1];
    const fieldRe = /([a-z_]+)=(?:"([^"]*)"|([^\s]+))/g;
    let field;
    while ((field = fieldRe.exec(fields))) {
      metadata[field[1]] = field[2] ?? field[3] ?? '';
    }
  }
  return metadata;
}

export function hasDestructiveSql(sql) {
  const withoutComments = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return /\bDROP\s+(?:TABLE|COLUMN|INDEX)\b/i.test(withoutComments) ||
    /\bALTER\s+TABLE\b[\s\S]*\bDROP\b/i.test(withoutComments) ||
    /\bALTER\s+TABLE\b[\s\S]*\bRENAME\b/i.test(withoutComments) ||
    /\bDELETE\s+FROM\b/i.test(withoutComments) ||
    /\bTRUNCATE\s+TABLE\b/i.test(withoutComments);
}

export function safetyFindings(dir = DRIZZLE_DIR, startNumber = SAFETY_METADATA_START) {
  const findings = [];
  for (const name of readdirSync(dir).sort()) {
    const match = /^(\d{4})_.*\.sql$/.exec(name);
    if (!match) continue;
    const num = match[1];
    if (num < startNumber) continue;
    const sql = readFileSync(resolve(dir, name), 'utf8');
    const metadata = parseMigrationSafetyMetadata(sql);
    const destructive = hasDestructiveSql(sql);
    const phase = metadata.phase;
    if (!phase) {
      findings.push({
        file: name,
        code: 'missing_phase',
        message:
          'new migrations must include -- shippie:migration phase=expand|backfill|contract',
      });
      continue;
    }
    if (!MIGRATION_PHASES.has(phase)) {
      findings.push({
        file: name,
        code: 'invalid_phase',
        message: `invalid migration phase "${phase}"`,
      });
    }
    if (destructive && phase !== 'contract') {
      findings.push({
        file: name,
        code: 'destructive_not_contract',
        message: 'destructive SQL must be marked phase=contract',
      });
    }
    if ((destructive || phase === 'contract') && !metadata.rollback) {
      findings.push({
        file: name,
        code: 'missing_rollback',
        message: 'contract/destructive migrations must declare rollback="..."',
      });
    }
    if ((destructive || phase === 'contract') && !metadata.compatible_worker) {
      findings.push({
        file: name,
        code: 'missing_compatible_worker',
        message: 'contract/destructive migrations must declare compatible_worker="..."',
      });
    }
  }
  return findings;
}

function main() {
  if (process.argv.includes('--next')) {
    process.stdout.write(nextMigrationNumber() + '\n');
    return;
  }

  const byNumber = migrationsByNumber();
  const grandfathered = [...byNumber]
    .filter(([num, files]) => files.length > 1 && GRANDFATHERED_DUPLICATES.has(num))
    .map(([num]) => num);
  const offenders = offendingDuplicates();
  const safety = safetyFindings();

  if (grandfathered.length > 0) {
    console.log(
      `[check-migrations] grandfathered duplicate(s) (applied in prod, left as-is): ${grandfathered.join(', ')}`,
    );
  }

  if (offenders.length === 0 && safety.length === 0) {
    console.log(
      `[check-migrations] OK - no new duplicate migration numbers or unsafe migration metadata gaps. Next free: ${nextMigrationNumber()}`,
    );
    return;
  }

  if (offenders.length > 0) {
    console.error('[check-migrations] FAIL - duplicate migration number(s) detected:');
    for (const { num, files } of offenders) {
      console.error(`  ${num}: ${files.join(', ')}`);
    }
    console.error(`Renumber the newer file to ${nextMigrationNumber()} or the next free number.`);
  }
  if (safety.length > 0) {
    console.error('[check-migrations] FAIL - migration release metadata issue(s):');
    for (const finding of safety) {
      console.error(`  ${finding.file}: ${finding.code} - ${finding.message}`);
    }
  }
  process.exit(1);
}

if (import.meta.main || process.argv[1]?.endsWith('check-migrations.mjs')) main();
