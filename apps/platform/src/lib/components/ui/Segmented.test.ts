import { describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Vitest runs in Node without jsdom. We verify behaviour by inspecting the
// component source — the same pattern used by Sheet.test.ts and FloatingDock.test.ts.
const src = readFileSync(new URL('./Segmented.svelte', import.meta.url), 'utf8');

describe('Segmented — props & structure', () => {
  test('declares options, value, onChange, and optional size props', () => {
    expect(src).toMatch(/options:\s*Option\[\]/);
    expect(src).toMatch(/value:\s*string/);
    expect(src).toMatch(/onChange:\s*\(v:\s*string\)\s*=>/);
    expect(src).toMatch(/size\?:\s*'sm'\s*\|\s*'md'/);
  });

  test('size defaults to md', () => {
    expect(src).toMatch(/size\s*=\s*'md'/);
  });

  test('renders a tablist container', () => {
    expect(src).toContain('role="tablist"');
  });

  test('each segment has role="tab"', () => {
    expect(src).toContain('role="tab"');
  });
});

describe('Segmented — active option gets active class and aria-selected=true', () => {
  test('active class is bound when opt.value === value', () => {
    // class:active={opt.value === value}
    expect(src).toMatch(/class:active=\{opt\.value\s*===\s*value\}/);
  });

  test('aria-selected is true for the active option', () => {
    expect(src).toMatch(/aria-selected=\{opt\.value\s*===\s*value\}/);
  });
});

describe('Segmented — clicking an option calls onChange with its value', () => {
  test('onclick handler calls select() with opt.value', () => {
    expect(src).toMatch(/onclick=\{\(\)\s*=>\s*select\(opt\.value\)\}/);
  });

  test('select() calls onChange when value differs', () => {
    expect(src).toMatch(/function select[\s\S]{0,60}onChange\(v\)/);
  });
});

describe('Segmented — keyboard navigation', () => {
  test('ArrowRight and ArrowLeft are handled', () => {
    expect(src).toContain("'ArrowRight'");
    expect(src).toContain("'ArrowLeft'");
  });

  test('Enter and Space select the focused segment', () => {
    expect(src).toContain("'Enter'");
    expect(src).toContain("' '");
  });

  test('roving tabindex: active segment has tabindex 0, others -1', () => {
    expect(src).toMatch(/return opt\.value\s*===\s*value\s*\?\s*0\s*:\s*-1/);
  });
});

describe('Segmented — tokens', () => {
  test('uses lumen-r-pill for border-radius', () => {
    expect(src).toContain('var(--lumen-r-pill)');
  });

  test('uses lumen-mono for label font', () => {
    expect(src).toContain('var(--lumen-mono)');
  });

  test('uses lumen-state-shareable-bg for active bg', () => {
    expect(src).toContain('var(--lumen-state-shareable-bg)');
  });

  test('active label colour is lumen-sunset', () => {
    expect(src).toContain('var(--lumen-sunset)');
  });

  test('idle label colour is lumen-tan', () => {
    expect(src).toContain('var(--lumen-tan)');
  });

  test('uses lumen-rule for border', () => {
    expect(src).toContain('var(--lumen-rule)');
  });

  test('contains no raw hex colour literals in CSS', () => {
    // Strip comment blocks
    const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '');
    // Allow rgba(...) blocks (used for backgrounds that reference token values)
    const noRgba = noComments.replace(/rgba?\([^)]*\)/g, '');
    expect(noRgba).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
    expect(noRgba).not.toMatch(/#[0-9A-Fa-f]{3}\b/);
  });

  test('uses lumen-ease for transition timing', () => {
    expect(src).toContain('var(--lumen-ease)');
  });

  test('respects prefers-reduced-motion by removing transitions', () => {
    expect(src).toContain('prefers-reduced-motion: reduce');
    expect(src).toMatch(/prefers-reduced-motion[\s\S]{0,200}transition:\s*none/);
  });
});
