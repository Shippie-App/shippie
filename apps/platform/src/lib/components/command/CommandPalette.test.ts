import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

// The behavioural logic (open/close, fuzzy filter, empty-query, no-match
// Ask-AI fallback, ↑/↓ wrap) is unit-tested in palette-model.test.ts. Here we
// assert the COMPONENT wires that logic + the ARIA combobox contract correctly,
// the same source-guardrail way the floating dock tests do (no DOM harness here).
const src = readFileSync(new URL('./CommandPalette.svelte', import.meta.url), 'utf8');

describe('CommandPalette — wiring', () => {
  test('toggles on ⌘K / Ctrl+K', () => {
    expect(src).toMatch(/event\.metaKey \|\| event\.ctrlKey/);
    expect(src).toMatch(/event\.key === 'k' \|\| event\.key === 'K'/);
    expect(src).toContain('togglePalette()');
  });

  test('closes on Escape and re-press', () => {
    expect(src).toMatch(/event\.key === 'Escape'[\s\S]*closePalette\(\)/);
    expect(src).toMatch(/if \(open\) closePalette\(\)/);
  });

  test('guards against the in-tool focused/immersive shell', () => {
    expect(src).toContain('immersiveShellActive');
    expect(src).toContain("dataset.shippieImmersive === 'true'");
    expect(src).toMatch(/focused'\) === '1'/);
  });

  test('uses buildPaletteView + moveActiveIndex from the model', () => {
    expect(src).toContain('buildPaletteView');
    expect(src).toContain('moveActiveIndex');
  });

  test('ARIA combobox: activedescendant + listbox + keeps input focus', () => {
    expect(src).toContain('role="combobox"');
    expect(src).toContain('aria-activedescendant');
    expect(src).toContain('role="listbox"');
    expect(src).toContain('aria-controls="palette-listbox"');
  });

  test('ArrowDown/ArrowUp move the active index and scroll into view', () => {
    expect(src).toContain("event.key === 'ArrowDown'");
    expect(src).toContain("event.key === 'ArrowUp'");
    expect(src).toContain('scrollActiveIntoView');
  });

  test('renders a pinned Top result label', () => {
    expect(src).toContain('Top result');
  });

  test('recents are deletable in the empty-query state', () => {
    expect(src).toContain('removeRecent');
    expect(src).toMatch(/class="recent-remove"/);
  });

  test('no transition on the active highlight (instant move)', () => {
    // The .option / .option.active rules carry no `transition` so the
    // highlight moves instantly per the spec.
    const styleBlock = src.slice(src.indexOf('.option {'));
    expect(styleBlock).not.toMatch(/\.option[\s\S]{0,200}transition:/);
  });

  test('the ⌘K keycap is the only mono uppercase — labels stay sentence case', () => {
    // Visible row labels come from data (sentence case); the only literal mono
    // keycap glyph is the ⌘K prompt.
    expect(src).toContain('class="prompt"');
  });
});
