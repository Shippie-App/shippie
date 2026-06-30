import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';

const source = readFileSync(fileURLToPath(new URL('./your-data-panel.ts', import.meta.url)), 'utf8');

describe('wrapper data panel copy', () => {
  test('uses the platform-wide device and phrase-sync language', () => {
    expect(source).toContain('This device now. Phrase backup and sync when you choose it.');
    expect(source).toContain('Back up &amp; sync is getting ready.');
    expect(source).toContain('This device</button>');
    expect(source).toContain('Back up &amp; sync</button>');
    expect(source).toContain('Shippie can store encrypted copies but cannot open them.');
    expect(source).not.toContain('Private sync is getting ready.');
    expect(source).not.toContain('Private backup');
    expect(source).not.toContain('Local only');
  });
});
