/**
 * Wayfarer AI gateway — pluggable, fails closed.
 *
 * Precedence:
 *   1. WAYFARER_AI_URL + WAYFARER_AI_TOKEN → HTTP gateway (operator frontier model)
 *   2. Shippie AI router (env.AI / SHIPPIE_AI_URL) → per-feature dynamic model route
 *   3. null → unavailable
 */
import { runFeatureTask, type ShippieAiEnv } from '$lib/server/ai/router';

/** The Workers-AI binding surface we use. */
export interface WorkersAi {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface WayfarerGuideEnv extends ShippieAiEnv {
  WAYFARER_AI_URL?: string;
  WAYFARER_AI_TOKEN?: string;
  AI?: WorkersAi;
}

export interface GuideGateway {
  complete(prompt: string, options?: GuideCompleteOptions): Promise<string>;
}

export interface GuideCompleteOptions {
  taskKey?: 'generate' | 'expand' | 'repair_json';
  system?: string;
  maxTokens?: number;
  cacheKey?: string;
  /** Output gate — the router won't cache or return text that fails it. */
  validate?: (text: string) => boolean;
}

// llama-3.1-8b-instruct was deprecated 2026-05-30 (error 5028). llama-3.3-70b
// follows the strict guide-JSON schema + local-friend voice far better than 8B.
export const WAYFARER_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

/** Coax text out of Workers AI response shapes. */
export function aiResponseText(out: unknown): string {
  if (typeof out === 'string') return out;
  if (out && typeof out === 'object') {
    const o = out as Record<string, unknown>;
    if (typeof o.response === 'string') return o.response;
    if (typeof o.result === 'string') return o.result;
    const result = o.result as Record<string, unknown> | undefined;
    if (result && typeof result.response === 'string') return result.response;
  }
  return '';
}

function httpGateway(url: string, token: string): GuideGateway {
  return {
    async complete(prompt: string): Promise<string> {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ prompt }),
        });
        if (!res.ok) return '';
        const data = await res.json() as { text?: string; response?: string; result?: string };
        return data.text ?? data.response ?? data.result ?? '';
      } catch {
        return '';
      }
    },
  };
}

function aiGateway(ai: WorkersAi, model: string = WAYFARER_AI_MODEL): GuideGateway {
  return {
    async complete(prompt: string): Promise<string> {
      try {
        const out = await ai.run(model, {
          messages: [
            { role: 'system', content: 'You are a knowledgeable travel guide that outputs JSON only.' },
            { role: 'user', content: prompt },
          ],
          // A full guide is ~1000-1500 output tokens; the Workers AI default
          // (~256) truncates the JSON mid-object → unparseable. Give it headroom.
          max_tokens: 3500,
        });
        return aiResponseText(out);
      } catch (err) {
        console.error('[wayfarer-guide] env.AI run failed:', err instanceof Error ? err.message : err);
        return '';
      }
    },
  };
}

function shippieGateway(env: WayfarerGuideEnv): GuideGateway {
  return {
    async complete(prompt: string, options: GuideCompleteOptions = {}): Promise<string> {
      const result = await runFeatureTask(env, {
        appSlug: 'wayfarer',
        featureKey: 'city_guide',
        taskKey: options.taskKey ?? 'generate',
        system: options.system ?? 'You are a knowledgeable travel guide that outputs JSON only.',
        user: prompt,
        maxTokens: options.maxTokens,
        cacheKey: options.cacheKey,
        validate: options.validate,
      });
      if (result.status === 'ok' || result.status === 'cached') return result.text;
      console.error('[wayfarer-guide] Shippie AI run failed:', result.status, result.route.routeKey, result.model.id);
      return '';
    },
  };
}

/**
 * Resolve a GuideGateway or null (unavailable).
 * Cast `(platform?.env ?? {}) as WayfarerGuideEnv` at the call site.
 */
export function resolveGuideGateway(env: WayfarerGuideEnv): GuideGateway | null {
  if (env.WAYFARER_AI_URL && env.WAYFARER_AI_TOKEN) {
    return httpGateway(env.WAYFARER_AI_URL, env.WAYFARER_AI_TOKEN);
  }
  if (env.SHIPPIE_AI_URL && env.SHIPPIE_AI_TOKEN) {
    return shippieGateway(env);
  }
  if (env.AI && typeof (env.AI as WorkersAi).run === 'function') {
    return shippieGateway(env);
  }
  return null;
}
