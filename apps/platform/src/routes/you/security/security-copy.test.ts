import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const setupPage = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');
const verifyPage = readFileSync(fileURLToPath(new URL('./verify/+page.svelte', import.meta.url)), 'utf8');

describe('you security copy', () => {
  it('presents phrase setup as Back up & sync instead of admin internals', () => {
    expect(setupPage).toContain('Set up your Shippie phrase.');
    expect(setupPage).toContain('Your phrase');
    expect(setupPage).toContain('Spare phrase');
    expect(setupPage).toContain('Turn on Back up &amp; sync.');
    expect(setupPage).not.toContain('phrase-primary');
    expect(setupPage).not.toContain('Primary phrase');
    expect(setupPage).not.toContain('Backup phrase');
    expect(setupPage).not.toContain('client-side key generation');
    expect(setupPage).not.toContain('break-glass');
    expect(setupPage).not.toContain('verified device');
  });

  it('keeps device approval language aligned with phrase sync', () => {
    expect(verifyPage).toContain('Approve this device.');
    expect(verifyPage).toContain('Use your phrase');
    expect(verifyPage).toContain('Back up &amp; sync');
    expect(verifyPage).not.toContain('Use your backup phrase');
    expect(verifyPage).not.toContain('Enter backup phrase');
  });
});
