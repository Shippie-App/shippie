import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('login copy', () => {
  it('does not promise opening maker before the user is signed in', () => {
    // The maker intent's title is a sign-in CTA ("Continue to Maker"), never
    // "Open Maker" — we don't imply the user is already in.
    expect(source).toContain("panelTitle: 'Continue to Maker'");
    expect(source).not.toContain('Open Maker');
  });

  it('keeps the sign-in card to one primary action', () => {
    // The idle sign-in card (everything before the first recovery-phrase
    // sub-panel) leads with the magic-link submit as its single sunset primary
    // CTA — no competing hero buttons. The recovery-phrase sub-flows
    // (`.phrase-panel`) are separate, mutually-exclusive steps, each with its
    // own step-scoped action; the idle-card phrase entry points are secondary
    // (`btn-phrase` / `btn-anon`), not primary.
    const idleCard = source.split('class="phrase-panel"')[0];
    const primaryCount = (idleCard.match(/class="btn--primary"/g) ?? []).length;
    expect(primaryCount).toBe(1);
    expect(source).not.toContain('class="continue-primary"');
    expect(source).not.toContain('class="browse-link"');
  });

  it('describes device and phrase options without old account jargon', () => {
    expect(source).toContain('Continue on this device');
    expect(source).toContain('Continue with phrase');
    expect(source).toContain('Set up phrase');
    expect(source).toContain('Shippie phrase');
    expect(source).not.toContain('Create an anonymous account');
    expect(source).not.toContain('Continue without an account');
    expect(source).not.toContain('Recovery phrase');
  });
});
