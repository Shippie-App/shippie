import { describe, expect, it } from 'vitest';
import { ledgerGateway, type CannonNewsUsage } from './ledger';
import { recordAiUsageEvent } from '../../ai/router';
import type { NewsGateway, RawCandidate } from './types';

function candidate(over: Partial<RawCandidate> = {}): RawCandidate {
  return {
    id: 'c1',
    sourceName: 'BBC Sport',
    url: 'https://bbc.co.uk/x',
    title: 'Arsenal sign a midfielder',
    text: 'Arsenal complete a signing.',
    publishedAt: '2026-06-10T09:00:00Z',
    ...over,
  };
}

const okGateway: NewsGateway = {
  summarise: async (c) => ({ title: c.title, body: `Summary of ${c.title}` }),
  verify: async (_s, corroborating) => ({
    confidence: 0.9,
    corroboratingSources: corroborating.map((c) => c.sourceName),
    faithful: true,
  }),
};

describe('ledgerGateway', () => {
  it('records one usage event per summarise/verify and forwards the result', async () => {
    const usages: CannonNewsUsage[] = [];
    const g = ledgerGateway(okGateway, (u) => { usages.push(u); });

    const summary = await g.summarise(candidate());
    expect(summary.body).toContain('Summary of');

    const verdict = await g.verify(summary, [candidate(), candidate({ id: 'c2', sourceName: 'The Athletic' })]);
    expect(verdict.faithful).toBe(true);

    expect(usages).toHaveLength(2);
    expect(usages[0].taskKey).toBe('summarise');
    expect(usages[0].status).toBe('ok');
    expect(usages[0].outputText).toContain('Summary of');
    expect(usages[1].taskKey).toBe('verify');
    expect(usages[1].inputText).toContain('reports');
  });

  it('marks an empty-body summary (fail-closed) as failed', async () => {
    const usages: CannonNewsUsage[] = [];
    const failGateway: NewsGateway = {
      summarise: async (c) => ({ title: c.title, body: '' }),
      verify: okGateway.verify,
    };
    const g = ledgerGateway(failGateway, (u) => { usages.push(u); });
    await g.summarise(candidate());
    expect(usages[0].status).toBe('failed');
  });

  it('never lets a throwing recorder break the gateway', async () => {
    const g = ledgerGateway(okGateway, () => { throw new Error('ledger down'); });
    await expect(g.summarise(candidate())).resolves.toMatchObject({ title: expect.any(String) });
  });
});

describe('recordAiUsageEvent', () => {
  it('inserts a row into ai_usage_events with the derived route key and estimates', async () => {
    const inserts: Array<{ sql: string; args: unknown[] }> = [];
    const fakeDb = {
      prepare(sql: string) {
        const stmt = {
          bind(...args: unknown[]) {
            return {
              async run() {
                inserts.push({ sql, args });
                return { success: true };
              },
            };
          },
        };
        return stmt;
      },
    };

    await recordAiUsageEvent(
      { DB: fakeDb as never },
      {
        appSlug: 'cannon',
        featureKey: 'news',
        taskKey: 'summarise',
        providerId: 'cloudflare-workers-ai',
        modelId: 'cf-llama-3-1-8b',
        inputText: 'system prompt and user payload text',
        outputText: '{"title":"x","body":"a longer body of summary text"}',
        latencyMs: 120,
      },
    );

    expect(inserts).toHaveLength(1);
    expect(inserts[0].sql).toContain('INSERT INTO ai_usage_events');
    // bind order from recordUsage: id, app_slug, feature_key, task_key, route_key, provider_id, model_id, prompt_version, status, ...
    const args = inserts[0].args;
    expect(args[1]).toBe('cannon'); // app_slug
    expect(args[2]).toBe('news'); // feature_key
    expect(args[3]).toBe('summarise'); // task_key
    expect(args[4]).toBe('cannon.news.summarise'); // route_key
    expect(args[5]).toBe('cloudflare-workers-ai'); // provider_id
    expect(args[6]).toBe('cf-llama-3-1-8b'); // model_id
    expect(args[8]).toBe('ok'); // status
    // estimated_usd is positive for an 'ok' call (index 11 in the bind list).
    expect(Number(args[11])).toBeGreaterThan(0);
  });
});
