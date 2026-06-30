import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./AppSwitcherSheet.svelte', import.meta.url)), 'utf8');

describe('AppSwitcherSheet labels', () => {
  it('uses the same Apps / Ship / You vocabulary as the primary shell', () => {
    const actions = source.match(/<nav class="switcher-nav"[\s\S]*?<\/nav>/)?.[0] ?? '';

    expect(actions).toContain('>Apps<');
    expect(actions).toContain('>Ship<');
    expect(actions).toContain('>You<');
    expect(actions).not.toContain('>Dock<');
    expect(actions).not.toContain('>Access<');
    expect(actions).not.toContain('>Data<');
  });

  it('renders rows via the AppRow primitive, not hardcoded relationship copy', () => {
    expect(source).toContain('AppRow');
    // These drift phrases now come from labels.ts via AppRow, never inline.
    expect(source).not.toContain('Running now');
    expect(source).not.toContain('Saved to Dock');
  });
});
