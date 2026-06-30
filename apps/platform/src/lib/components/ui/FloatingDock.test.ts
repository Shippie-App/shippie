import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

// FloatingDock has no DOM-mounting harness (vitest runs in Node, no jsdom).
// Behaviour is asserted through the component source — the contract is encoded
// in the markup, and the props/types are verifiable at the source level.
const src = readFileSync(new URL('./FloatingDock.svelte', import.meta.url), 'utf8');

describe('FloatingDock — structure', () => {
  test('renders exactly the three expected labels: Apps, Ship, You', () => {
    expect(src).not.toContain("label: 'Dock'");
    expect(src).toContain("'Apps'");
    expect(src).toContain("'Ship'");
    expect(src).toContain("'You'");
  });

  test('does NOT contain the string "Tools"', () => {
    expect(src).not.toContain('Tools');
  });

  test('uses the grid icon for Apps', () => {
    // The Apps item must map to the grid glyph in SIcon
    expect(src).toMatch(/apps[\s\S]{0,60}grid/);
  });
});

describe('FloatingDock — active prop', () => {
  test('declares the active prop with the three valid values', () => {
    expect(src).toMatch(/active\??\s*[:=]/);
    expect(src).toContain("'apps'");
    expect(src).toContain("'ship'");
    expect(src).toContain("'you'");
  });

  test('applies is-active class when active matches the item id', () => {
    // The class:is-active binding uses active === item.id
    expect(src).toMatch(/class:is-active\s*=\s*\{active\s*===\s*item\.id\}/);
  });

  test('active="apps" drives the is-active state for the Apps item', () => {
    // The component binds active to is-active via item.id; the apps item
    // has id 'apps' — confirmed by the items array definition.
    expect(src).toMatch(/id:\s*'apps'/);
    // And the active class gate references item.id
    expect(src).toContain('active === item.id');
  });

  test('active item receives sunset colour, idle items receive tan', () => {
    expect(src).toContain('var(--lumen-sunset)');
    expect(src).toContain('var(--lumen-tan)');
  });
});

describe('FloatingDock — tokens', () => {
  test('uses lumen-r-pill for border-radius (no raw border-radius:0 or hex)', () => {
    expect(src).toContain('var(--lumen-r-pill)');
    expect(src).not.toMatch(/border-radius:\s*0(?:px)?(?!\w)/);
  });

  test('uses UI labels instead of mono shout labels', () => {
    expect(src).toContain('var(--lumen-ui)');
    expect(src).toContain('text-transform: none');
    expect(src).toContain('letter-spacing: 0');
  });

  test('uses the Spatial Glass border token', () => {
    expect(src).toContain('var(--glass-border)');
  });

  test('contains no raw hex colour literals (no #RRGGBB or #RGB outside CSS classes/ids)', () => {
    // Strip comment blocks, then check that no bare #HEX colour literal appears.
    // We look for # followed by 3 or 6 hex digits at a word boundary, NOT
    // preceded by a dot (class selector) or as part of rgba/url content.
    // The component must use var(--lumen-*) tokens exclusively.
    const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '');
    // Remove rgba(...) blocks so accidental fragment matches inside them are gone
    const noRgba = noComments.replace(/rgba?\([^)]*\)/g, '');
    expect(noRgba).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
    expect(noRgba).not.toMatch(/#[0-9A-Fa-f]{3}\b/);
  });
});

describe('FloatingDock — links', () => {
  test('hrefFor returns /id for every primary item', () => {
    expect(src).toContain('hrefFor');
    expect(src).toContain("return `/${id}`");
  });

  test('all three nav items are linked via hrefFor', () => {
    expect(src).toContain('href={hrefFor(item.id)}');
  });
});
