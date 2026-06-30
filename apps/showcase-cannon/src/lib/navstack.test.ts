import { describe, it, expect } from 'vitest';
import { navReduce, type NavLayer, type NavState } from './navstack';

const empty: NavState = { layers: [] };
const matchL: NavLayer = { kind: 'match', id: 'm1' };
const entryL: NavLayer = { kind: 'entry', id: 'e1' };

describe('navReduce', () => {
  it('pushes a layer onto the stack', () => {
    const s = navReduce(empty, { type: 'push', layer: matchL });
    expect(s.layers).toEqual([matchL]);
  });

  it('pop removes only the top layer', () => {
    const s = navReduce({ layers: [matchL, entryL] }, { type: 'pop' });
    expect(s.layers).toEqual([matchL]);
  });

  it('pop on an empty stack is a no-op (never throws)', () => {
    expect(navReduce(empty, { type: 'pop' }).layers).toEqual([]);
  });

  it('push de-dupes an identical top layer (no double-push from re-render)', () => {
    const s = navReduce({ layers: [matchL] }, { type: 'push', layer: { ...matchL } });
    expect(s.layers).toEqual([matchL]);
  });

  it('reset replaces the whole stack (used for a tab switch)', () => {
    const s = navReduce({ layers: [matchL, entryL] }, { type: 'reset', layers: [] });
    expect(s.layers).toEqual([]);
  });

  it('top returns the last layer or null', () => {
    expect(navReduce(empty, { type: 'pop' }).layers.at(-1) ?? null).toBeNull();
  });
});
