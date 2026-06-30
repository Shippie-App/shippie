import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const tabSource = readFileSync(fileURLToPath(new URL('./YourDataTab.svelte', import.meta.url)), 'utf8');
const backupSource = readFileSync(fileURLToPath(new URL('./BackupPane.svelte', import.meta.url)), 'utf8');

describe('your data copy', () => {
  it('positions manual files as export and phrase as everyday backup', () => {
    expect(tabSource).toContain('Use your Shippie phrase for backup and sync');
    expect(tabSource).toContain("{ value: 'backup', label: 'Export' }");
    expect(backupSource).toContain('Export & restore');
    expect(backupSource).toContain('For everyday backup and sync, use your Shippie phrase from You.');
    expect(backupSource).not.toContain('<Section eyebrow="Backup"');
  });
});
