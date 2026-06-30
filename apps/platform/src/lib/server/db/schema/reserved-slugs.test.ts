import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { RESERVED_SLUGS_SEED } from './reserved-slugs';

// The reserved_slugs table is seeded by hand-written SQL migrations because
// db:migrate runs `wrangler d1 migrations apply`, not drizzle-kit. 0039 is the
// original full seed; later slugs are added by follow-up migrations (e.g. 0093
// reserves the collect-route slugs `f`/`b`) because 0039 is already applied on
// remote D1 and editing it would no-op there. This guard fails if the
// RESERVED_SLUGS_SEED constant and the union of seed migrations drift apart,
// which would silently leave a reserved slug claimable in production. Add new
// seed migration filenames here as they're created.
const SEED_MIGRATION_FILES = [
  '0039_seed_reserved_slugs.sql',
  '0093_reserve_f_b_slugs.sql',
  '0107_reserve_restore_v_slugs.sql',
  '0115_reserve_ship_slug.sql',
];
const migrationSql = SEED_MIGRATION_FILES.map((file) =>
  readFileSync(new URL(`../../../../../drizzle/${file}`, import.meta.url), 'utf8'),
).join('\n');
const routesDir = new URL('../../../../routes/', import.meta.url);
const APP_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

describe('reserved slug seed', () => {
  it('has no duplicate slugs in the constant', () => {
    const slugs = RESERVED_SLUGS_SEED.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('seeds every constant entry across the seed migrations', () => {
    const missing = RESERVED_SLUGS_SEED.filter((r) => !migrationSql.includes(`('${r.slug}', `));
    expect(missing.map((r) => r.slug)).toEqual([]);
  });

  it('uses INSERT OR IGNORE in every seed migration so re-runs are idempotent', () => {
    for (const file of SEED_MIGRATION_FILES) {
      const sql = readFileSync(new URL(`../../../../../drizzle/${file}`, import.meta.url), 'utf8');
      expect(sql, file).toMatch(/INSERT OR IGNORE INTO reserved_slugs/i);
    }
  });

  it('reserves the live route-collision slugs that would shadow real routes', () => {
    const slugs = new Set(RESERVED_SLUGS_SEED.map((r) => r.slug));
    for (const route of ['run', 'you', 'c', 'glance', 'today', 'arcade', 'labs', 'invite']) {
      expect(slugs.has(route)).toBe(true);
    }
  });

  it('reserves every top-level static route name that could be claimed as an app slug', () => {
    const reserved = new Set(RESERVED_SLUGS_SEED.map((r) => r.slug));
    const claimableRouteNames = readdirSync(routesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => APP_SLUG_RE.test(name));

    const missing = claimableRouteNames.filter((name) => !reserved.has(name));
    expect(missing).toEqual([]);
  });
});
