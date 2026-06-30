/**
 * Edge AI provider resolution — the server-side seam for "plug any API AI in".
 *
 * The container's local AI worker serves the on-device tasks (classify, embed,
 * sentiment, moderate, vision). The *generative* tasks (summarise, generate,
 * translate) need a bigger model, so they fall back to an {@link EdgeAiProvider}
 * resolved here. Precedence mirrors the Cannon news gateway exactly:
 *
 *   1. An explicit external HTTP service (`SHIPPIE_AI_URL` + `SHIPPIE_AI_TOKEN`)
 *      — point it at any provider (OpenAI / Anthropic / a self-hosted model)
 *      behind a thin shim that speaks the AiRunRequest/AiRunResult shape.
 *   2. The Cloudflare Workers-AI binding (`env.AI`) — the on-platform default.
 *   3. `unavailableEdgeProvider` — degrades gracefully when neither is set.
 *
 * Fail-closed and non-throwing throughout: any network / parse / model error
 * yields `{ source: 'unavailable' }` so the caller (and the app) degrades
 * cleanly rather than surfacing an error.
 */
import {
  isEdgeTask,
  unavailableEdgeProvider,
  type AiRunRequest,
  type AiRunResult,
  type EdgeAiProvider,
  type EdgeTask,
} from '@shippie/ai-contract';

/** The minimal Workers-AI binding surface we use. `run(model, inputs)` → result. */
export interface WorkersAi {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface EdgeAiEnv {
  /** External HTTP AI service — any provider behind an AiRunRequest→AiRunResult shim. */
  SHIPPIE_AI_URL?: string;
  /** Bearer token for the above. Both must be present to select the HTTP provider. */
  SHIPPIE_AI_TOKEN?: string;
  /** Cloudflare Workers AI binding (`[ai] binding = "AI"` in wrangler.toml). */
  AI?: WorkersAi;
}

/** Default Workers-AI chat model for the generative tasks. */
export const EDGE_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8';

/** Per-task system prompt. Translate reads the target language from options. */
const SYSTEM_FOR: Record<EdgeTask, (options?: Record<string, unknown>) => string> = {
  generate: () =>
    'You are a concise assistant embedded in a device-first app. Answer only what is asked, in plain language.',
  summarise: () =>
    'Summarise the input in 1–3 sentences, in plain language. State only what the input states — invent nothing.',
  translate: (options) => {
    const to = typeof options?.to === 'string' ? options.to : typeof options?.targetLang === 'string' ? options.targetLang : 'English';
    return `Translate the input into ${to}. Output only the translation, with no commentary.`;
  },
};

/** Coax the response text out of the several shapes `env.AI.run` can return. */
function aiResponseText(out: unknown): string {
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

function unavailable(task: AiRunRequest['task']): AiRunResult {
  return { task, output: null, source: 'unavailable' };
}

/**
 * A Workers-AI-backed provider. Runs generative tasks through a chat-style
 * `env.AI.run(model, { messages })` call. Non-throwing: any failure or empty
 * output yields `unavailable`.
 */
export function workersAiProvider(ai: WorkersAi, model: string = EDGE_AI_MODEL): EdgeAiProvider {
  return {
    async run(req: AiRunRequest): Promise<AiRunResult> {
      if (!isEdgeTask(req.task)) return unavailable(req.task);
      try {
        const system = SYSTEM_FOR[req.task](req.options);
        const user = typeof req.input === 'string' ? req.input : JSON.stringify(req.input);
        const out = await ai.run(model, {
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        });
        const text = aiResponseText(out);
        if (!text) return unavailable(req.task);
        return { task: req.task, output: text, source: 'edge' };
      } catch {
        return unavailable(req.task);
      }
    },
  };
}

/**
 * A thin HTTP-backed provider. POSTs the AiRunRequest to the configured
 * endpoint and expects an AiRunResult back. Lets an operator point at any
 * provider via a shim. Non-throwing: any network/parse failure → unavailable.
 */
export function httpProvider(url: string, token: string, fetchImpl: typeof fetch = fetch): EdgeAiProvider {
  return {
    async run(req: AiRunRequest): Promise<AiRunResult> {
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify(req),
        });
        if (!res.ok) return unavailable(req.task);
        const data = (await res.json()) as Partial<AiRunResult> | null;
        if (!data || typeof data !== 'object' || typeof data.output === 'undefined') {
          return unavailable(req.task);
        }
        const source = data.source === 'local' || data.source === 'edge' ? data.source : 'edge';
        return { task: req.task, output: data.output, source };
      } catch {
        return unavailable(req.task);
      }
    },
  };
}

/**
 * Resolve the active edge provider from the environment. See the module
 * docstring for precedence. Always returns a provider (never null) — the
 * `unavailableEdgeProvider` is the safe default.
 */
export function resolveEdgeAiProvider(env: EdgeAiEnv, fetchImpl: typeof fetch = fetch): EdgeAiProvider {
  if (env.SHIPPIE_AI_URL && env.SHIPPIE_AI_TOKEN) {
    return httpProvider(env.SHIPPIE_AI_URL, env.SHIPPIE_AI_TOKEN, fetchImpl);
  }
  if (env.AI && typeof env.AI.run === 'function') {
    return workersAiProvider(env.AI);
  }
  return unavailableEdgeProvider;
}
