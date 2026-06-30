import { describe, expect, test } from 'vitest';
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const DRIZZLE_DIR = resolve(REPO_ROOT, 'apps', 'platform', 'drizzle');

const DOCUMENTED_DUPLICATES: Record<string, string> = {
  '0012': 'pre-existing applied-state split: mevrouw seed and caffeine-log seed',
  '0038': 'pre-existing applied-state split: analytics index and world-cup-fantasy private seed',
  '0039': 'pre-existing applied-state split: golazo seed and reserved slugs',
  '0066': 'cannon player-stories vs docklands surfaces (both applied to prod)',
  '0067': 'cannon export vs user-dock (both applied to prod)',
  '0068': 'cannon data-audit vs arcade surface sweep (both applied to prod)',
  '0070': 'cannon lastresult-audit vs drop_reports (both applied to prod)',
  '0105': 'fermentation seed vs legacy outreach prospects (both applied to prod)',
  '0106': 'vault base vs legacy outreach plays (both applied to prod)',
  '0107': 'restore/v slug reservation vs legacy outreach Gmail rail (both applied to prod)',
  '0108': 'vault transfers vs legacy outreach modular sources (both applied to prod)',
  '0109': 'AI usage events vs legacy outreach source runs (both applied to prod)',
};

describe('drizzle migration numbering', () => {
  test('new migrations do not introduce duplicate numeric prefixes', () => {
    const files = readdirSync(DRIZZLE_DIR).filter((file) => /^\d{4}_.*\.sql$/.test(file));
    const byPrefix = new Map<string, string[]>();
    for (const file of files) {
      const prefix = file.slice(0, 4);
      byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), file]);
    }

    const duplicates = [...byPrefix.entries()]
      .filter(([, group]) => group.length > 1)
      .map(([prefix]) => prefix)
      .sort();

    // Every duplicate that exists must be one we've documented and accepted —
    // no NEW undocumented collisions. We assert a subset (not equality) because
    // the documented set may legitimately be larger than what's present in a
    // given checkout: the sanitized public mirror omits the private outreach
    // migrations, which removes some of the grandfathered collisions while the
    // documentation (a superset) still records them.
    const documented = new Set(Object.keys(DOCUMENTED_DUPLICATES));
    const undocumented = duplicates.filter((prefix) => !documented.has(prefix));
    expect(undocumented).toEqual([]);
  });
});
