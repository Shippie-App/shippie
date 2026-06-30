import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_MODELS,
  DEFAULT_AI_PROVIDERS,
  DEFAULT_AI_TASK_ROUTES,
  runFeatureTask,
  type AiTaskRoute,
  type D1Like,
  type KvLike,
} from './router';

class FakeD1 implements D1Like {
  providers = new Map(DEFAULT_AI_PROVIDERS.map((provider) => [provider.id, provider]));
  models = new Map(DEFAULT_AI_MODELS.map((model) => [model.id, model]));
  routes = new Map(DEFAULT_AI_TASK_ROUTES.map((route) => [route.routeKey, route]));
  usage: Array<Record<string, unknown>> = [];
  throwOnRead = false;

  constructor(routes: AiTaskRoute[] = []) {
    for (const route of routes) this.routes.set(route.routeKey, route);
  }

  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const stmt = {
      bind(...values: unknown[]) {
        args = values;
        return stmt;
      },
      async first<T>() {
        if (db.throwOnRead) throw new Error('table missing');
        return db.first<T>(sql, args);
      },
      async all<T>() {
        return { results: [] as T[] };
      },
      async run() {
        return db.run(sql, args);
      },
    };
    return stmt;
  }

  private async first<T>(sql: string, args: unknown[]): Promise<T | null> {
    if (/FROM ai_task_routes/.test(sql)) {
      const key = `${args[0]}.${args[1]}.${args[2]}`;
      const route = this.routes.get(key);
      return route ? routeRow(route) as T : null;
    }
    if (/FROM ai_providers/.test(sql)) {
      const provider = this.providers.get(String(args[0]));
      return provider
        ? {
            id: provider.id,
            kind: provider.kind,
            displayName: provider.displayName,
            baseUrl: provider.baseUrl,
            enabled: provider.enabled ? 1 : 0,
          } as T
        : null;
    }
    if (/FROM ai_models/.test(sql)) {
      const model = this.models.get(String(args[0]));
      return model
        ? {
            id: model.id,
            providerId: model.providerId,
            modelRef: model.modelRef,
            displayName: model.displayName,
            inputUsdPerM: model.inputUsdPerM,
            outputUsdPerM: model.outputUsdPerM,
            cachedInputUsdPerM: model.cachedInputUsdPerM,
            notes: model.notes,
            enabled: model.enabled ? 1 : 0,
          } as T
        : null;
    }
    if (/FROM ai_usage_events/.test(sql) && /COUNT/.test(sql)) {
      const routeKey = String(args[0]);
      const rows = this.usage.filter(
        (row) => row.routeKey === routeKey && row.status !== 'cached' && row.status !== 'budget_held',
      );
      return {
        calls: rows.length,
        usd: rows.reduce((sum, row) => sum + Number(row.estimatedUsd ?? 0), 0),
      } as T;
    }
    return null;
  }

  private async run(sql: string, args: unknown[]): Promise<unknown> {
    if (/INSERT INTO ai_usage_events/.test(sql)) {
      this.usage.push({
        id: args[0],
        appSlug: args[1],
        featureKey: args[2],
        taskKey: args[3],
        routeKey: args[4],
        providerId: args[5],
        modelId: args[6],
        promptVersion: args[7],
        status: args[8],
        inputTokensEst: args[9],
        outputTokensEst: args[10],
        estimatedUsd: args[11],
        latencyMs: args[12],
        cacheHit: args[13],
      });
    }
    return {};
  }
}

class FakeKv implements KvLike {
  values = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async put(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

describe('runFeatureTask', () => {
  it('runs the default feature route and logs usage', async () => {
    const run = vi.fn(async () => ({ response: 'hello' }));
    const db = new FakeD1();
    const result = await runFeatureTask(
      { AI: { run }, DB: db },
      { appSlug: 'shippie', featureKey: 'generic', taskKey: 'generate', system: 'sys', user: 'hi' },
    );

    expect(result.status).toBe('ok');
    expect(result.model.id).toBe('cf-llama-3-1-8b');
    expect(run).toHaveBeenCalledWith('@cf/meta/llama-3.1-8b-instruct-fp8', expect.objectContaining({ messages: expect.any(Array) }));
    expect(db.usage[0]).toMatchObject({ routeKey: 'shippie.generic.generate', modelId: 'cf-llama-3-1-8b', status: 'ok' });
  });

  it('can switch one feature route to another model dynamically', async () => {
    const run = vi.fn(async () => ({ response: '{"ok":true}' }));
    const base = DEFAULT_AI_TASK_ROUTES.find((route) => route.routeKey === 'cannon.news.verify')!;
    const db = new FakeD1([{ ...base, modelId: 'cf-glm-5-2' }]);

    const result = await runFeatureTask(
      { AI: { run }, DB: db },
      { appSlug: 'cannon', featureKey: 'news', taskKey: 'verify', system: 'verify', user: '{}' },
    );

    expect(result.status).toBe('ok');
    expect(result.model.id).toBe('cf-glm-5-2');
    expect(run).toHaveBeenCalledWith('@cf/zai-org/glm-5.2', expect.any(Object));
  });

  it('serves route cache hits without spending again', async () => {
    const run = vi.fn(async () => ({ response: '{"title":"T","body":"B"}' }));
    const db = new FakeD1();
    const cache = new FakeKv();
    const input = {
      appSlug: 'cannon',
      featureKey: 'news',
      taskKey: 'summarise',
      system: 'summarise',
      user: '{"title":"T"}',
      cacheKey: 'candidate-1',
    };

    const first = await runFeatureTask({ AI: { run }, DB: db, CACHE: cache }, input);
    const second = await runFeatureTask({ AI: { run }, DB: db, CACHE: cache }, input);

    expect(first.status).toBe('ok');
    expect(second.status).toBe('cached');
    expect(second.estimatedUsd).toBe(0);
    expect(run).toHaveBeenCalledTimes(1);
    expect(db.usage.map((row) => row.status)).toEqual(['ok', 'cached']);
  });

  it('holds a route when its daily cap is exhausted', async () => {
    const run = vi.fn(async () => ({ response: 'should not run' }));
    const base = DEFAULT_AI_TASK_ROUTES.find((route) => route.routeKey === 'shippie.generic.generate')!;
    const db = new FakeD1([{ ...base, dailyCallCap: 0 }]);

    const result = await runFeatureTask(
      { AI: { run }, DB: db },
      { appSlug: 'shippie', featureKey: 'generic', taskKey: 'generate', system: 'sys', user: 'hi' },
    );

    expect(result.status).toBe('budget_held');
    expect(run).not.toHaveBeenCalled();
  });

  it('falls back to compiled defaults if D1 route tables are not readable', async () => {
    const run = vi.fn(async () => ({ response: 'default ok' }));
    const db = new FakeD1();
    db.throwOnRead = true;

    const result = await runFeatureTask(
      { AI: { run }, DB: db },
      { appSlug: 'shippie', featureKey: 'generic', taskKey: 'summarise', system: 'sys', user: 'text' },
    );

    expect(result.status).toBe('ok');
    expect(result.route.routeKey).toBe('shippie.generic.summarise');
  });

  it('ignores a cached entry that fails the validate gate and regenerates', async () => {
    let call = 0;
    const run = vi.fn(async () => ({ response: call++ === 0 ? '{"truncated' : '{"ok":true}' }));
    const base = DEFAULT_AI_TASK_ROUTES.find((r) => r.routeKey === 'shippie.generic.generate')!;
    const db = new FakeD1([{ ...base, cacheTtlSeconds: 3600 }]);
    const cache = new FakeKv();
    const input = {
      appSlug: 'shippie',
      featureKey: 'generic',
      taskKey: 'generate',
      system: 'sys',
      user: 'hi',
      cacheKey: 'poison-1',
    } as const;

    // First run with no gate poisons the cache with truncated text.
    const poison = await runFeatureTask({ AI: { run }, DB: db, CACHE: cache }, input);
    expect(poison.status).toBe('ok');
    expect([...cache.values.values()][0]).toBe('{"truncated');

    // Second run WITH a gate must ignore the poisoned entry and regenerate.
    const result = await runFeatureTask(
      { AI: { run }, DB: db, CACHE: cache },
      { ...input, validate: (text) => text.trim().endsWith('}') },
    );

    expect(result.status).toBe('ok');
    expect(result.cacheHit).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    expect([...cache.values.values()][0]).toBe('{"ok":true}'); // healed
  });

  it('retries generation until the validate gate passes, and never caches invalid output', async () => {
    let call = 0;
    const run = vi.fn(async () => ({ response: call++ === 0 ? '{"truncated' : '{"ok":true}' }));
    const base = DEFAULT_AI_TASK_ROUTES.find((r) => r.routeKey === 'shippie.generic.generate')!;
    const db = new FakeD1([{ ...base, retryLimit: 2, cacheTtlSeconds: 3600 }]);
    const cache = new FakeKv();

    const result = await runFeatureTask(
      { AI: { run }, DB: db, CACHE: cache },
      {
        appSlug: 'shippie',
        featureKey: 'generic',
        taskKey: 'generate',
        system: 'sys',
        user: 'hi',
        cacheKey: 'retry-1',
        validate: (text) => text.trim().endsWith('}'),
      },
    );

    expect(result.status).toBe('ok');
    expect(run).toHaveBeenCalledTimes(2);
    // The cached value must be the valid generation, not the truncated first draft.
    expect([...cache.values.values()].every((v) => v.endsWith('}'))).toBe(true);
  });

  it('fails cleanly (no ok, empty text) when every attempt fails the validate gate', async () => {
    const run = vi.fn(async () => ({ response: '{"truncated' }));
    const base = DEFAULT_AI_TASK_ROUTES.find((r) => r.routeKey === 'shippie.generic.generate')!;
    const db = new FakeD1([{ ...base, retryLimit: 1, cacheTtlSeconds: 3600 }]);
    const cache = new FakeKv();

    const result = await runFeatureTask(
      { AI: { run }, DB: db, CACHE: cache },
      {
        appSlug: 'shippie',
        featureKey: 'generic',
        taskKey: 'generate',
        system: 'sys',
        user: 'hi',
        cacheKey: 'fail-1',
        validate: (text) => text.trim().endsWith('}'),
      },
    );

    expect(result.status).toBe('failed');
    expect(result.text).toBe('');
    expect(cache.values.size).toBe(0); // nothing poisoned the cache
  });
});

function routeRow(route: AiTaskRoute) {
  return {
    id: route.id,
    appSlug: route.appSlug,
    featureKey: route.featureKey,
    taskKey: route.taskKey,
    routeKey: route.routeKey,
    providerId: route.providerId,
    modelId: route.modelId,
    promptVersion: route.promptVersion,
    maxTokens: route.maxTokens,
    temperature: route.temperature,
    retryLimit: route.retryLimit,
    cacheTtlSeconds: route.cacheTtlSeconds,
    dailyCallCap: route.dailyCallCap,
    dailyUsdCap: route.dailyUsdCap,
    enabled: route.enabled ? 1 : 0,
  };
}
