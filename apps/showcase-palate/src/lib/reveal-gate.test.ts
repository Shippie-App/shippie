import { describe, test, expect } from 'bun:test';
import { makeRevealGate } from './reveal-gate.ts';

describe('makeRevealGate', () => {
  test('reveals exactly once even when fired repeatedly', () => {
    let count = 0;
    const gate = makeRevealGate(() => { count += 1; });
    gate.fire();
    gate.fire();
    gate.fire();
    expect(count).toBe(1);
    expect(gate.fired).toBe(true);
  });

  test('first caller wins — a later fire is a no-op (timeout vs init race)', () => {
    const order: string[] = [];
    const gate = makeRevealGate(() => order.push('revealed'));
    // init settles first…
    gate.fire();
    // …then the fallback timeout fires — must not reveal again.
    gate.fire();
    expect(order).toEqual(['revealed']);
  });

  test('starts unfired', () => {
    const gate = makeRevealGate(() => {});
    expect(gate.fired).toBe(false);
  });
});
