import { describe, expect, it, vi } from 'vitest';
import { AiCallBudget, aiCallsKey, meterGateway, type BudgetKv } from './budget';
import type { NewsGateway } from './types';

const NOW = Date.parse('2026-06-10T12:00:00Z');

/** A tiny in-memory KV stub. */
function fakeKv(seed: Record<string, string> = {}): BudgetKv & { store: Record<string, string> } {
  const store: Record<string, string> = { ...seed };
  return {
    store,
    async get(k) { return store[k] ?? null; },
    async put(k, v) { store[k] = v; },
  };
}

const realGateway: NewsGateway = {
  summarise: async (c) => ({ title: c.title, body: `Summary: ${c.title}` }),
  verify: async (_s, corroborating) => ({
    confidence: 0.95,
    corroboratingSources: corroborating.map((c) => c.sourceName),
    faithful: true,
  }),
};

describe('AiCallBudget', () => {
  it('consumes against the cap and persists the tally', async () => {
    const kv = fakeKv();
    const budget = new AiCallBudget(kv, 2, NOW);
    expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(false); // cap hit
    expect(kv.store[aiCallsKey(NOW)]).toBe('2');
  });

  it('respects an existing same-day tally', async () => {
    const kv = fakeKv({ [aiCallsKey(NOW)]: '5' });
    const budget = new AiCallBudget(kv, 5, NOW);
    expect(await budget.tryConsume()).toBe(false);
  });
});

describe('meterGateway — cost cap stops AI calls after N', () => {
  it('passes through under cap, then fails closed + logs cap-reached once', async () => {
    const kv = fakeKv();
    const budget = new AiCallBudget(kv, 1, NOW); // exactly one call allowed
    const onCap = vi.fn();
    const summarise = vi.fn(realGateway.summarise);
    const verify = vi.fn(realGateway.verify);
    const metered = meterGateway({ summarise, verify }, budget, onCap);

    // First call (summarise) consumes the single allowed call → real.
    const s1 = await metered.summarise({ id: '1', sourceName: 'BBC', title: 'T', text: 'x', publishedAt: '2026-06-10T09:00:00Z' });
    expect(s1.body).toBe('Summary: T');
    expect(summarise).toHaveBeenCalledTimes(1);

    // Second call (verify) is over cap → fail-closed verdict, real verify NOT called.
    const v = await metered.verify({ title: 'T', body: 'b' }, []);
    expect(v).toEqual({ faithful: false, corroboratingSources: [], confidence: 0 });
    expect(verify).not.toHaveBeenCalled();

    // A further over-cap summarise yields an empty body (cannot publish).
    const s2 = await metered.summarise({ id: '2', sourceName: 'BBC', title: 'T2', text: 'x', publishedAt: '2026-06-10T09:00:00Z' });
    expect(s2.body).toBe('');

    expect(onCap).toHaveBeenCalledTimes(1); // logged exactly once
  });
});
