/**
 * Shippie AI router.
 *
 * Apps call feature-level tasks (`cannon` + `today.lead_report` + `summarise`);
 * the platform resolves provider/model/budget/cache dynamically. The router is
 * deliberately D1-first but table-missing safe, so deploys do not break while a
 * migration is rolling out.
 */

export interface WorkersAi {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      all<T = unknown>(): Promise<{ results?: T[] }>;
      run(): Promise<unknown>;
    };
    first<T = unknown>(): Promise<T | null>;
    all<T = unknown>(): Promise<{ results?: T[] }>;
    run(): Promise<unknown>;
  };
}

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface ShippieAiEnv {
  AI?: WorkersAi;
  DB?: D1Like;
  CACHE?: KvLike;
  SHIPPIE_AI_URL?: string;
  SHIPPIE_AI_TOKEN?: string;
  CANNON_NEWS_AI_URL?: string;
  CANNON_NEWS_AI_TOKEN?: string;
  WAYFARER_AI_URL?: string;
  WAYFARER_AI_TOKEN?: string;
}

export type AiProviderKind = 'cloudflare_workers_ai' | 'openai_compatible_http' | 'self_hosted_http' | 'unavailable';
export type AiRunStatus =
  | 'ok'
  | 'unavailable'
  | 'failed'
  | 'cached'
  | 'budget_held'
  | 'parse_failed'
  | 'verify_failed';

export interface AiProviderConfig {
  id: string;
  kind: AiProviderKind;
  displayName: string;
  baseUrl: string | null;
  enabled: boolean;
}

export interface AiModelConfig {
  id: string;
  providerId: string;
  modelRef: string;
  displayName: string;
  inputUsdPerM: number;
  outputUsdPerM: number;
  cachedInputUsdPerM: number;
  notes: string | null;
  enabled: boolean;
}

export interface AiTaskRoute {
  id: string;
  appSlug: string;
  featureKey: string;
  taskKey: string;
  routeKey: string;
  providerId: string;
  modelId: string;
  promptVersion: string;
  maxTokens: number;
  temperature: number | null;
  retryLimit: number;
  cacheTtlSeconds: number;
  dailyCallCap: number | null;
  dailyUsdCap: number | null;
  enabled: boolean;
}

export interface ShippieAiRunInput {
  appSlug: string;
  featureKey: string;
  taskKey: string;
  system: string;
  user: string;
  promptVersion?: string;
  maxTokens?: number;
  temperature?: number | null;
  cacheKey?: string;
  cacheTtlSeconds?: number;
  statusOverride?: AiRunStatus;
  fetchImpl?: typeof fetch;
  /**
   * Optional output gate. When supplied, the router (a) ignores a cached entry
   * that fails it, (b) keeps retrying generation until a result passes or
   * attempts are exhausted, and (c) never caches output that fails it. This
   * stops a single truncated/malformed generation from poisoning the cache for
   * the whole TTL — critical for tasks that demand parseable JSON.
   */
  validate?: (text: string) => boolean;
}

export interface ShippieAiRunResult {
  text: string;
  status: AiRunStatus;
  route: AiTaskRoute;
  model: AiModelConfig;
  provider: AiProviderConfig;
  cacheHit: boolean;
  estimatedUsd: number;
  inputTokensEst: number;
  outputTokensEst: number;
  latencyMs: number;
  retryCount: number;
}

export const DEFAULT_AI_PROVIDERS: AiProviderConfig[] = [
  {
    id: 'cloudflare-workers-ai',
    kind: 'cloudflare_workers_ai',
    displayName: 'Cloudflare Workers AI',
    baseUrl: null,
    enabled: true,
  },
  {
    id: 'shippie-http',
    kind: 'openai_compatible_http',
    displayName: 'Shippie HTTP AI',
    baseUrl: null,
    enabled: true,
  },
  {
    id: 'unavailable',
    kind: 'unavailable',
    displayName: 'Unavailable',
    baseUrl: null,
    enabled: true,
  },
];

export const DEFAULT_AI_MODELS: AiModelConfig[] = [
  {
    id: 'cf-llama-3-1-8b',
    providerId: 'cloudflare-workers-ai',
    // @cf/meta/llama-3.1-8b-instruct was deprecated 2026-05-30 (error 5028);
    // the fp8 variant is the current replacement.
    modelRef: '@cf/meta/llama-3.1-8b-instruct-fp8',
    displayName: 'Llama 3.1 8B Instruct',
    inputUsdPerM: 0.28,
    outputUsdPerM: 0.83,
    cachedInputUsdPerM: 0,
    notes: 'Cheap default for concise summaries and verification gates.',
    enabled: true,
  },
  {
    id: 'cf-llama-3-3-70b-fast',
    providerId: 'cloudflare-workers-ai',
    modelRef: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    displayName: 'Llama 3.3 70B Fast',
    inputUsdPerM: 0.293,
    outputUsdPerM: 2.253,
    cachedInputUsdPerM: 0,
    notes: 'Stronger JSON generation for richer app features.',
    enabled: true,
  },
  {
    id: 'cf-glm-4-7-flash',
    providerId: 'cloudflare-workers-ai',
    modelRef: '@cf/zai-org/glm-4.7-flash',
    displayName: 'GLM 4.7 Flash',
    inputUsdPerM: 0.06,
    outputUsdPerM: 0.4,
    cachedInputUsdPerM: 0,
    notes: 'Low-cost fast model for repair/rewrite tasks.',
    enabled: true,
  },
  {
    id: 'cf-glm-5-2',
    providerId: 'cloudflare-workers-ai',
    modelRef: '@cf/zai-org/glm-5.2',
    displayName: 'GLM 5.2',
    inputUsdPerM: 1.4,
    outputUsdPerM: 4.4,
    cachedInputUsdPerM: 0.26,
    notes: 'Available on Workers AI; reserve for hard reasoning/quality routes.',
    enabled: true,
  },
  {
    id: 'unavailable-model',
    providerId: 'unavailable',
    modelRef: 'unavailable',
    displayName: 'Unavailable',
    inputUsdPerM: 0,
    outputUsdPerM: 0,
    cachedInputUsdPerM: 0,
    notes: 'Safe fallback when no provider is configured.',
    enabled: true,
  },
];

export const DEFAULT_AI_TASK_ROUTES: AiTaskRoute[] = [
  route('shippie-generic-generate', 'shippie', 'generic', 'generate', 'cf-llama-3-1-8b', {
    maxTokens: 700,
    cacheTtlSeconds: 0,
  }),
  route('shippie-generic-summarise', 'shippie', 'generic', 'summarise', 'cf-llama-3-1-8b', {
    maxTokens: 450,
    cacheTtlSeconds: 0,
  }),
  route('shippie-generic-translate', 'shippie', 'generic', 'translate', 'cf-llama-3-1-8b', {
    maxTokens: 800,
    cacheTtlSeconds: 0,
  }),
  route('cannon-news-summarise', 'cannon', 'news', 'summarise', 'cf-llama-3-1-8b', {
    maxTokens: 450,
    cacheTtlSeconds: 60 * 60 * 24,
    dailyCallCap: 600,
    dailyUsdCap: 5,
  }),
  route('cannon-news-verify', 'cannon', 'news', 'verify', 'cf-llama-3-1-8b', {
    maxTokens: 260,
    cacheTtlSeconds: 60 * 60 * 24,
    dailyCallCap: 600,
    dailyUsdCap: 5,
  }),
  route('wayfarer-city-guide-generate', 'wayfarer', 'city_guide', 'generate', 'cf-llama-3-3-70b-fast', {
    // Guides now carry 10 tips + 8 language phrases — give the output headroom
    // so the JSON doesn't truncate mid-object.
    maxTokens: 4500,
    // Generation is non-deterministic; retry inside the router so one truncated
    // draft doesn't surface as a failure (paired with the caller's validate gate).
    retryLimit: 2,
    cacheTtlSeconds: 60 * 60 * 24 * 14,
    dailyCallCap: 1000,
    dailyUsdCap: 25,
  }),
  route('wayfarer-city-guide-expand', 'wayfarer', 'city_guide', 'expand', 'cf-llama-3-1-8b', {
    maxTokens: 900,
    cacheTtlSeconds: 60 * 60 * 24 * 30,
    dailyCallCap: 2000,
    dailyUsdCap: 15,
  }),
  route('wayfarer-city-guide-repair-json', 'wayfarer', 'city_guide', 'repair_json', 'cf-glm-4-7-flash', {
    maxTokens: 1800,
    cacheTtlSeconds: 0,
    dailyCallCap: 1000,
    dailyUsdCap: 10,
  }),
];

function route(
  id: string,
  appSlug: string,
  featureKey: string,
  taskKey: string,
  modelId: string,
  opts: Partial<AiTaskRoute> = {},
): AiTaskRoute {
  return {
    id,
    appSlug,
    featureKey,
    taskKey,
    routeKey: `${appSlug}.${featureKey}.${taskKey}`,
    providerId: opts.providerId ?? 'cloudflare-workers-ai',
    modelId,
    promptVersion: opts.promptVersion ?? 'v1',
    maxTokens: opts.maxTokens ?? 800,
    temperature: opts.temperature ?? null,
    retryLimit: opts.retryLimit ?? 0,
    cacheTtlSeconds: opts.cacheTtlSeconds ?? 0,
    dailyCallCap: opts.dailyCallCap ?? null,
    dailyUsdCap: opts.dailyUsdCap ?? null,
    enabled: opts.enabled ?? true,
  };
}

export function routeKey(appSlug: string, featureKey: string, taskKey: string): string {
  return `${appSlug}.${featureKey}.${taskKey}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function estimateUsd(model: AiModelConfig, inputTokens: number, outputTokens: number, cacheHit = false): number {
  const inputRate = cacheHit && model.cachedInputUsdPerM > 0 ? model.cachedInputUsdPerM : model.inputUsdPerM;
  return (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * model.outputUsdPerM;
}

function textFromAiOutput(out: unknown): string {
  if (typeof out === 'string') return out;
  if (out && typeof out === 'object') {
    const obj = out as Record<string, unknown>;
    if (typeof obj.response === 'string') return obj.response;
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.result === 'string') return obj.result;
    const result = obj.result as Record<string, unknown> | undefined;
    if (result && typeof result.response === 'string') return result.response;
    if (Array.isArray(obj.choices)) {
      const first = obj.choices[0] as Record<string, unknown> | undefined;
      const message = first?.message as Record<string, unknown> | undefined;
      if (typeof message?.content === 'string') return message.content;
      if (typeof first?.text === 'string') return first.text;
    }
  }
  return '';
}

function defaultProvider(id: string): AiProviderConfig {
  return DEFAULT_AI_PROVIDERS.find((p) => p.id === id) ?? DEFAULT_AI_PROVIDERS[0]!;
}

function defaultModel(id: string): AiModelConfig {
  return DEFAULT_AI_MODELS.find((m) => m.id === id) ?? DEFAULT_AI_MODELS[0]!;
}

function defaultRoute(appSlug: string, featureKey: string, taskKey: string): AiTaskRoute {
  return (
    DEFAULT_AI_TASK_ROUTES.find((r) => r.appSlug === appSlug && r.featureKey === featureKey && r.taskKey === taskKey) ??
    route(`${appSlug}-${featureKey}-${taskKey}`.replace(/[^a-z0-9-]/gi, '-'), appSlug, featureKey, taskKey, 'cf-llama-3-1-8b')
  );
}

function rowBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'undefined' || value === null) return fallback;
  return value === true || value === 1;
}

async function firstOrNull<T>(db: D1Like | undefined, sql: string, values: unknown[] = []): Promise<T | null> {
  if (!db) return null;
  try {
    return await db.prepare(sql).bind(...values).first<T>();
  } catch {
    return null;
  }
}

async function resolveRoute(env: ShippieAiEnv, appSlug: string, featureKey: string, taskKey: string): Promise<AiTaskRoute> {
  const fallback = defaultRoute(appSlug, featureKey, taskKey);
  const row = await firstOrNull<Record<string, unknown>>(
    env.DB,
    `
      SELECT
        id,
        app_slug AS appSlug,
        feature_key AS featureKey,
        task_key AS taskKey,
        route_key AS routeKey,
        provider_id AS providerId,
        model_id AS modelId,
        prompt_version AS promptVersion,
        max_tokens AS maxTokens,
        temperature,
        retry_limit AS retryLimit,
        cache_ttl_seconds AS cacheTtlSeconds,
        daily_call_cap AS dailyCallCap,
        daily_usd_cap AS dailyUsdCap,
        enabled
      FROM ai_task_routes
      WHERE app_slug = ? AND feature_key = ? AND task_key = ?
      LIMIT 1
    `,
    [appSlug, featureKey, taskKey],
  );
  if (!row) return fallback;
  return {
    ...fallback,
    id: String(row.id ?? fallback.id),
    appSlug: String(row.appSlug ?? fallback.appSlug),
    featureKey: String(row.featureKey ?? fallback.featureKey),
    taskKey: String(row.taskKey ?? fallback.taskKey),
    routeKey: String(row.routeKey ?? fallback.routeKey),
    providerId: String(row.providerId ?? fallback.providerId),
    modelId: String(row.modelId ?? fallback.modelId),
    promptVersion: String(row.promptVersion ?? fallback.promptVersion),
    maxTokens: Number(row.maxTokens ?? fallback.maxTokens),
    temperature: row.temperature === null || typeof row.temperature === 'undefined' ? null : Number(row.temperature),
    retryLimit: Number(row.retryLimit ?? fallback.retryLimit),
    cacheTtlSeconds: Number(row.cacheTtlSeconds ?? fallback.cacheTtlSeconds),
    dailyCallCap: row.dailyCallCap === null || typeof row.dailyCallCap === 'undefined' ? null : Number(row.dailyCallCap),
    dailyUsdCap: row.dailyUsdCap === null || typeof row.dailyUsdCap === 'undefined' ? null : Number(row.dailyUsdCap),
    enabled: rowBool(row.enabled, fallback.enabled),
  };
}

async function resolveProvider(env: ShippieAiEnv, id: string): Promise<AiProviderConfig> {
  const fallback = defaultProvider(id);
  const row = await firstOrNull<Record<string, unknown>>(
    env.DB,
    `SELECT id, kind, display_name AS displayName, base_url AS baseUrl, enabled FROM ai_providers WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!row) return fallback;
  return {
    id: String(row.id ?? fallback.id),
    kind: String(row.kind ?? fallback.kind) as AiProviderKind,
    displayName: String(row.displayName ?? fallback.displayName),
    baseUrl: typeof row.baseUrl === 'string' ? row.baseUrl : fallback.baseUrl,
    enabled: rowBool(row.enabled, fallback.enabled),
  };
}

async function resolveModel(env: ShippieAiEnv, id: string): Promise<AiModelConfig> {
  const fallback = defaultModel(id);
  const row = await firstOrNull<Record<string, unknown>>(
    env.DB,
    `
      SELECT
        id,
        provider_id AS providerId,
        model_ref AS modelRef,
        display_name AS displayName,
        input_usd_per_m AS inputUsdPerM,
        output_usd_per_m AS outputUsdPerM,
        cached_input_usd_per_m AS cachedInputUsdPerM,
        notes,
        enabled
      FROM ai_models
      WHERE id = ?
      LIMIT 1
    `,
    [id],
  );
  if (!row) return fallback;
  return {
    id: String(row.id ?? fallback.id),
    providerId: String(row.providerId ?? fallback.providerId),
    modelRef: String(row.modelRef ?? fallback.modelRef),
    displayName: String(row.displayName ?? fallback.displayName),
    inputUsdPerM: Number(row.inputUsdPerM ?? fallback.inputUsdPerM),
    outputUsdPerM: Number(row.outputUsdPerM ?? fallback.outputUsdPerM),
    cachedInputUsdPerM: Number(row.cachedInputUsdPerM ?? fallback.cachedInputUsdPerM),
    notes: typeof row.notes === 'string' ? row.notes : fallback.notes,
    enabled: rowBool(row.enabled, fallback.enabled),
  };
}

async function budgetAllows(
  env: ShippieAiEnv,
  routeConfig: AiTaskRoute,
  model: AiModelConfig,
  inputTokensEst: number,
): Promise<boolean> {
  if (!env.DB) return true;
  if (routeConfig.dailyCallCap === null && routeConfig.dailyUsdCap === null) return true;
  try {
    const row = await env.DB.prepare(
      `
        SELECT
          COUNT(*) AS calls,
          COALESCE(SUM(estimated_usd), 0) AS usd
        FROM ai_usage_events
        WHERE route_key = ?
          AND status NOT IN ('cached', 'budget_held')
          AND created_at >= datetime('now', 'start of day')
      `,
    ).bind(routeConfig.routeKey).first<{ calls: number; usd: number }>();
    const calls = Number(row?.calls ?? 0);
    const usd = Number(row?.usd ?? 0);
    if (routeConfig.dailyCallCap !== null && calls >= routeConfig.dailyCallCap) return false;
    if (routeConfig.dailyUsdCap !== null) {
      const projected = estimateUsd(model, inputTokensEst, routeConfig.maxTokens);
      if (usd + projected > routeConfig.dailyUsdCap) return false;
    }
  } catch {
    return true;
  }
  return true;
}

function cacheKeyFor(routeConfig: AiTaskRoute, model: AiModelConfig, input: ShippieAiRunInput): string {
  const key = input.cacheKey ?? stableHash(`${input.system}\n${input.user}`);
  return `ai-cache:v1:${routeConfig.routeKey}:${model.id}:${routeConfig.promptVersion}:${key}`;
}

function outputHash(text: string): string | null {
  return text ? stableHash(text) : null;
}

async function recordUsage(
  env: ShippieAiEnv,
  usage: {
    appSlug: string;
    featureKey: string;
    taskKey: string;
    routeKey: string;
    providerId: string;
    modelId: string;
    promptVersion: string;
    status: AiRunStatus;
    inputTokensEst: number;
    outputTokensEst: number;
    estimatedUsd: number;
    latencyMs: number;
    cacheHit: boolean;
    retryCount: number;
    inputHash: string;
    outputHash: string | null;
    traceId: string;
  },
): Promise<void> {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      `
        INSERT INTO ai_usage_events
          (id, created_at, app_slug, feature_key, task_key, route_key, provider_id, model_id,
           prompt_version, status, input_tokens_est, output_tokens_est, estimated_usd,
           latency_ms, cache_hit, retry_count, input_hash, output_hash, trace_id)
        VALUES (?, datetime('now'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).bind(
      crypto.randomUUID(),
      usage.appSlug,
      usage.featureKey,
      usage.taskKey,
      usage.routeKey,
      usage.providerId,
      usage.modelId,
      usage.promptVersion,
      usage.status,
      usage.inputTokensEst,
      usage.outputTokensEst,
      usage.estimatedUsd,
      usage.latencyMs,
      usage.cacheHit ? 1 : 0,
      usage.retryCount,
      usage.inputHash,
      usage.outputHash,
      usage.traceId,
    ).run();
  } catch {
    // Observability must never break app features.
  }
}

async function callHttpProvider(
  env: ShippieAiEnv,
  input: ShippieAiRunInput,
  provider: AiProviderConfig,
  model: AiModelConfig,
): Promise<string> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const legacy =
    input.appSlug === 'cannon' && env.CANNON_NEWS_AI_URL && env.CANNON_NEWS_AI_TOKEN
      ? { url: env.CANNON_NEWS_AI_URL, token: env.CANNON_NEWS_AI_TOKEN }
      : input.appSlug === 'wayfarer' && env.WAYFARER_AI_URL && env.WAYFARER_AI_TOKEN
        ? { url: env.WAYFARER_AI_URL, token: env.WAYFARER_AI_TOKEN }
        : null;
  const url = provider.baseUrl ?? legacy?.url ?? env.SHIPPIE_AI_URL;
  const token = legacy?.token ?? env.SHIPPIE_AI_TOKEN;
  if (!url || !token) return '';
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({
      app: input.appSlug,
      feature: input.featureKey,
      task: input.taskKey,
      model: model.modelRef,
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.user },
      ],
      max_tokens: input.maxTokens,
      temperature: input.temperature,
    }),
  });
  if (!res.ok) return '';
  const data = await res.json().catch(() => null);
  return textFromAiOutput(data);
}

async function callProvider(
  env: ShippieAiEnv,
  input: ShippieAiRunInput,
  provider: AiProviderConfig,
  model: AiModelConfig,
  maxTokens: number,
  temperature: number | null,
): Promise<string> {
  if (!provider.enabled || !model.enabled) return '';
  if (provider.kind === 'unavailable') return '';
  if (provider.kind === 'cloudflare_workers_ai') {
    if (!env.AI || typeof env.AI.run !== 'function') return '';
    const payload: Record<string, unknown> = {
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.user },
      ],
      max_tokens: maxTokens,
    };
    if (typeof temperature === 'number') payload.temperature = temperature;
    return textFromAiOutput(await env.AI.run(model.modelRef, payload));
  }
  return callHttpProvider(env, { ...input, maxTokens, temperature }, provider, model);
}

export async function runFeatureTask(env: ShippieAiEnv, input: ShippieAiRunInput): Promise<ShippieAiRunResult> {
  const started = Date.now();
  const traceId = crypto.randomUUID();
  const routeConfig = await resolveRoute(env, input.appSlug, input.featureKey, input.taskKey);
  const model = await resolveModel(env, routeConfig.modelId);
  let provider = await resolveProvider(env, routeConfig.providerId || model.providerId);
  if (provider.kind === 'cloudflare_workers_ai' && env.SHIPPIE_AI_URL && env.SHIPPIE_AI_TOKEN) {
    provider = await resolveProvider(env, 'shippie-http');
  }
  const maxTokens = input.maxTokens ?? routeConfig.maxTokens;
  const temperature = typeof input.temperature === 'number' ? input.temperature : routeConfig.temperature;
  const cacheTtl = input.cacheTtlSeconds ?? routeConfig.cacheTtlSeconds;
  const fullInput = `${input.system}\n${input.user}`;
  const inputTokensEst = estimateTokens(fullInput);
  const inputHash = stableHash(fullInput);
  const key = cacheKeyFor(routeConfig, model, input);

  const finish = async (status: AiRunStatus, text: string, cacheHit: boolean, retryCount = 0): Promise<ShippieAiRunResult> => {
    const outputTokensEst = text ? estimateTokens(text) : 0;
    const estimatedUsd = status === 'ok' ? estimateUsd(model, inputTokensEst, outputTokensEst, false) : 0;
    const result: ShippieAiRunResult = {
      text,
      status,
      route: routeConfig,
      model,
      provider,
      cacheHit,
      estimatedUsd,
      inputTokensEst,
      outputTokensEst,
      latencyMs: Date.now() - started,
      retryCount,
    };
    await recordUsage(env, {
      appSlug: routeConfig.appSlug,
      featureKey: routeConfig.featureKey,
      taskKey: routeConfig.taskKey,
      routeKey: routeConfig.routeKey,
      providerId: provider.id,
      modelId: model.id,
      promptVersion: routeConfig.promptVersion,
      status,
      inputTokensEst,
      outputTokensEst,
      estimatedUsd,
      latencyMs: result.latencyMs,
      cacheHit,
      retryCount,
      inputHash,
      outputHash: outputHash(text),
      traceId,
    });
    return result;
  };

  if (!routeConfig.enabled) return finish('unavailable', '', false);

  if (cacheTtl > 0 && env.CACHE) {
    try {
      const cached = await env.CACHE.get(key);
      if (cached !== null && (!input.validate || input.validate(cached))) {
        return finish('cached', cached, true);
      }
    } catch {
      // Cache is an optimisation only.
    }
  }

  if (!(await budgetAllows(env, routeConfig, model, inputTokensEst))) {
    return finish('budget_held', '', false);
  }

  let text = '';
  let retryCount = 0;
  const attempts = Math.max(1, routeConfig.retryLimit + 1);
  for (let attempt = 0; attempt < attempts; attempt++) {
    retryCount = attempt;
    try {
      text = await callProvider(env, input, provider, model, maxTokens, temperature);
      if (text && (!input.validate || input.validate(text))) break;
    } catch {
      text = '';
    }
  }

  if (!text) return finish(provider.kind === 'unavailable' ? 'unavailable' : 'failed', '', false, retryCount);

  // Attempts exhausted with output that still fails the caller's gate: fail
  // cleanly (empty text) rather than handing back unparseable output as 'ok'.
  if (input.validate && !input.validate(text)) {
    return finish('failed', '', false, retryCount);
  }

  // Only cache output that passes the caller's gate — never poison the cache
  // with a truncated/malformed result.
  if (cacheTtl > 0 && env.CACHE && (!input.validate || input.validate(text))) {
    try {
      await env.CACHE.put(key, text, { expirationTtl: cacheTtl });
    } catch {
      // Cache write failure should not change the app result.
    }
  }

  return finish(input.statusOverride ?? 'ok', text, false, retryCount);
}

/**
 * Record a single AI call that did NOT flow through `runFeatureTask` into the
 * central usage ledger (`ai_usage_events`). Background pipelines (e.g. the
 * Cannon news gate) call Workers AI directly, so without this their spend is
 * invisible to /admin/ai. The route key is derived the same way the router
 * does (`app.feature.task`), so these rows land in the by-app, by-route, and
 * by-model breakdowns alongside router-driven traffic. Token/cost estimates
 * reuse the router's own heuristic (`estimateTokens` / `estimateUsd`).
 *
 * Best-effort and table-missing safe (recordUsage swallows errors): an
 * observability write must never break an app feature.
 */
export async function recordAiUsageEvent(
  env: Pick<ShippieAiEnv, 'DB'>,
  call: {
    appSlug: string;
    featureKey: string;
    taskKey: string;
    /** Defaults to the model's provider; pass to be explicit (e.g. 'cloudflare-workers-ai'). */
    providerId?: string;
    /** A DEFAULT_AI_MODELS id used for pricing; defaults to the cheap llama default. */
    modelId?: string;
    promptVersion?: string;
    status?: AiRunStatus;
    /** The full prompt text (system + user) used for input-token estimation. */
    inputText: string;
    /** The model's output text used for output-token estimation. */
    outputText: string;
    latencyMs: number;
    cacheHit?: boolean;
  },
): Promise<void> {
  const model = defaultModel(call.modelId ?? 'cf-llama-3-1-8b');
  const status = call.status ?? 'ok';
  const inputTokensEst = estimateTokens(call.inputText);
  const outputTokensEst = call.outputText ? estimateTokens(call.outputText) : 0;
  const estimatedUsd = status === 'ok' ? estimateUsd(model, inputTokensEst, outputTokensEst, call.cacheHit ?? false) : 0;
  await recordUsage(env, {
    appSlug: call.appSlug,
    featureKey: call.featureKey,
    taskKey: call.taskKey,
    routeKey: routeKey(call.appSlug, call.featureKey, call.taskKey),
    providerId: call.providerId ?? model.providerId,
    modelId: model.id,
    promptVersion: call.promptVersion ?? 'v1',
    status,
    inputTokensEst,
    outputTokensEst,
    estimatedUsd,
    latencyMs: call.latencyMs,
    cacheHit: call.cacheHit ?? false,
    retryCount: 0,
    inputHash: stableHash(call.inputText),
    outputHash: call.outputText ? stableHash(call.outputText) : null,
    traceId: crypto.randomUUID(),
  });
}

export async function recordAiSourceEvent(
  env: Pick<ShippieAiEnv, 'DB'>,
  event: {
    appSlug: string;
    sourceKind: string;
    sourceName: string;
    urlHash?: string | null;
    status: string;
    itemsSeen?: number;
    itemsNew?: number;
    latencyMs?: number;
    estimatedUsd?: number;
  },
): Promise<void> {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      `
        INSERT INTO ai_source_events
          (id, created_at, app_slug, source_kind, source_name, url_hash, status,
           items_seen, items_new, latency_ms, estimated_usd)
        VALUES (?, datetime('now'), ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).bind(
      crypto.randomUUID(),
      event.appSlug,
      event.sourceKind,
      event.sourceName,
      event.urlHash ?? null,
      event.status,
      event.itemsSeen ?? 0,
      event.itemsNew ?? 0,
      event.latencyMs ?? 0,
      event.estimatedUsd ?? 0,
    ).run();
  } catch {
    // Source telemetry is non-critical.
  }
}

export const shippieAiAdminDefaults = {
  providers: DEFAULT_AI_PROVIDERS,
  models: DEFAULT_AI_MODELS,
  routes: DEFAULT_AI_TASK_ROUTES,
  generatedAt: nowIso,
};
