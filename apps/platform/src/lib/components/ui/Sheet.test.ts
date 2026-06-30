import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

// Sheet has no DOM-mounting harness in this package (vitest runs in node with
// no jsdom). We assert the behaviour through the component source the same way
// FloatingDock.test.ts does — the contract is encoded in the markup + styles.
const src = readFileSync(new URL('./Sheet.svelte', import.meta.url), 'utf8');

describe('Sheet — side prop', () => {
  test('declares a side prop defaulting to bottom', () => {
    expect(src).toMatch(/side\?:\s*'bottom'\s*\|\s*'right'/);
    expect(src).toMatch(/side\s*=\s*'bottom'/);
  });

  test("side='right' applies the right-panel class", () => {
    expect(src).toContain("class:side-right={side === 'right'}");
  });

  test('right panel is anchored top/bottom/right at 420px on tablet+', () => {
    const block = src.slice(src.indexOf('.sheet.side-right'));
    expect(block).toMatch(/width:\s*min\(420px,\s*100%\)/);
    expect(block).toMatch(/right:\s*0/);
    expect(block).toMatch(/top:\s*0/);
    expect(block).toMatch(/bottom:\s*0/);
    // The slide-in transform.
    expect(src).toMatch(/translateX\(100%\)/);
  });

  test('right panel only specialises at the tablet+ breakpoint', () => {
    // The side-right rules live inside a (min-width: 641px) media query so
    // mobile keeps the bottom-sheet behaviour.
    const idx = src.indexOf('.sheet.side-right');
    const mediaBefore = src.lastIndexOf('@media (min-width: 641px)', idx);
    expect(mediaBefore).toBeGreaterThan(-1);
  });

  test('drag-to-dismiss is disabled for the right panel', () => {
    expect(src).toMatch(/if \(side === 'right'\) return;/);
  });

  test('Escape still calls onClose (shared dismiss path, unchanged)', () => {
    // onKeydown wires Escape → onClose() regardless of side; that handler is
    // untouched by the side feature.
    expect(src).toMatch(/e\.key === 'Escape' && dismissOnEscape[\s\S]*onClose\(\)/);
  });

  test('bottom remains the default and keeps the centred-modal rules', () => {
    expect(src).toMatch(/transform:\s*translateY\(-50%\)/);
  });
});
