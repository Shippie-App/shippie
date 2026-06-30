import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./+layout.svelte', import.meta.url)), 'utf8');

describe('admin nav', () => {
  it('does not surface the retired outreach/cold growth tools', () => {
    expect(source).not.toContain('/admin/cold');
    expect(source).not.toContain('/admin/outreach');
    expect(source.toLowerCase()).not.toContain('acme');
  });

  it('still surfaces the core platform admin sections', () => {
    expect(source).toContain('href="/admin/moderation"');
    expect(source).toContain('href="/admin/ops"');
  });
});
