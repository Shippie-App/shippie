import { describe, expect, test } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  hasDestructiveSql,
  parseMigrationSafetyMetadata,
  safetyFindings,
} from './check-migrations.mjs';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'shippie-migrations-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('migration release safety metadata', () => {
  test('parses shippie migration metadata comments', () => {
    expect(
      parseMigrationSafetyMetadata(
        '-- shippie:migration phase=contract rollback="restore backup" compatible_worker="2026-06-27"\nDROP TABLE old;',
      ),
    ).toEqual({
      phase: 'contract',
      rollback: 'restore backup',
      compatible_worker: '2026-06-27',
    });
  });

  test('detects destructive SQL outside comments', () => {
    expect(hasDestructiveSql('-- DROP TABLE old\nALTER TABLE apps ADD COLUMN x TEXT;')).toBe(false);
    expect(hasDestructiveSql('ALTER TABLE apps DROP COLUMN x;')).toBe(true);
    expect(hasDestructiveSql('DELETE FROM app_events;')).toBe(true);
  });

  test('requires phase metadata for new migrations', () =>
    withTempDir((dir) => {
      writeFileSync(join(dir, '0117_missing_phase.sql'), 'ALTER TABLE apps ADD COLUMN x TEXT;');
      expect(safetyFindings(dir)).toEqual([
        expect.objectContaining({ file: '0117_missing_phase.sql', code: 'missing_phase' }),
      ]);
    }));

  test('allows additive expand migrations with phase metadata', () =>
    withTempDir((dir) => {
      writeFileSync(
        join(dir, '0117_expand.sql'),
        '-- shippie:migration phase=expand\nALTER TABLE apps ADD COLUMN x TEXT;',
      );
      expect(safetyFindings(dir)).toEqual([]);
    }));

  test('requires contract metadata for destructive migrations', () =>
    withTempDir((dir) => {
      writeFileSync(
        join(dir, '0117_drop.sql'),
        '-- shippie:migration phase=expand\nDROP TABLE old_table;',
      );
      expect(safetyFindings(dir)).toEqual([
        expect.objectContaining({ code: 'destructive_not_contract' }),
        expect.objectContaining({ code: 'missing_rollback' }),
        expect.objectContaining({ code: 'missing_compatible_worker' }),
      ]);
    }));

  test('allows documented contract migrations', () =>
    withTempDir((dir) => {
      writeFileSync(
        join(dir, '0117_contract.sql'),
        '-- shippie:migration phase=contract rollback="restore from backup" compatible_worker="2026-06-27"\nDROP TABLE old_table;',
      );
      expect(safetyFindings(dir)).toEqual([]);
    }));
});
