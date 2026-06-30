import { describe, test, expect } from 'bun:test';
import { makeBootGate } from './boot-gate';

describe('makeBootGate', () => {
  test('starts closed — no render, no persist', () => {
    const gate = makeBootGate(() => {});
    expect(gate.canRender).toBe(false);
    expect(gate.canPersist).toBe(false);
  });

  test('timeout reveals the UI but never enables persistence', () => {
    // This is the restore-loss guard: when the UI is revealed by the fallback
    // timeout (init still pending), an initial empty state must NOT be written
    // back, or it could overwrite an auto-restore that lands moments later.
    const gate = makeBootGate(() => {});
    gate.onTimeout();
    expect(gate.canRender).toBe(true);
    expect(gate.canPersist).toBe(false);
  });

  test('settled enables both render and persistence', () => {
    const gate = makeBootGate(() => {});
    gate.onSettled();
    expect(gate.canRender).toBe(true);
    expect(gate.canPersist).toBe(true);
  });

  test('timeout-then-settled ends with persistence enabled', () => {
    const gate = makeBootGate(() => {});
    gate.onTimeout();
    expect(gate.canPersist).toBe(false);
    gate.onSettled();
    expect(gate.canPersist).toBe(true);
  });

  test('notifies on each real transition, not on redundant calls', () => {
    let n = 0;
    const gate = makeBootGate(() => { n += 1; });
    gate.onTimeout();   // render: false -> true
    gate.onTimeout();   // no-op
    gate.onSettled();   // persist: false -> true
    gate.onSettled();   // no-op
    expect(n).toBe(2);
  });
});
