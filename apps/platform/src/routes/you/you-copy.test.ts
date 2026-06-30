import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('you page copy', () => {
  it('keeps the two data modes simple and avoids paid/free framing', () => {
    expect(source).toContain('Two simple ways to use Shippie.');
    expect(source).toContain('This device only');
    expect(source).toContain('Back up &amp; sync');
    expect(source).toContain('Sign in');
    expect(source).toContain('Set up phrase');
    expect(source.toLowerCase()).not.toContain('free');
  });
});
