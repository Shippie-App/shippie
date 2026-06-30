/**
 * @shippie/ai-contract — the provider-agnostic AI contract.
 *
 * One shared seam so every consumer (the container AI Web Worker, an iframe
 * app via the bridge, a server cron) speaks the same task vocabulary, and any
 * provider can be plugged in behind a single interface:
 *
 *   - local Transformers.js (on-device, the 5 local tasks)
 *   - Cloudflare Workers AI (`env.AI`)
 *   - an external HTTP API (OpenAI / Anthropic / Mistral / … via a thin shim)
 *   - a future self-hosted or local generative model
 *
 * Layers that compose ON TOP of this contract:
 *   - `ShippieLocalAi` (`@shippie/local-runtime-contract`) — the on-device
 *     model adapter that serves the local tasks.
 *   - Domain gateways (e.g. The Cannon's `NewsGateway`) — task-specific
 *     adapters that call a provider under the hood and add their own policy
 *     (fail-closed verification, etc.).
 *
 * This package is types-only plus a few tiny pure helpers — zero runtime deps,
 * safe to import from a Web Worker, a Cloudflare Worker, or the browser.
 */

/** Every task the AI layer can be asked to perform. */
export type AiTask =
  // Local-capable (on-device backends can serve these).
  | 'classify'
  | 'embed'
  | 'sentiment'
  | 'moderate'
  | 'vision'
  // Generative — require an {@link EdgeAiProvider}.
  | 'summarise'
  | 'generate'
  | 'translate';

/** Where a result was produced. */
export type AiSource = 'local' | 'edge' | 'unavailable';

/** The compute backend a *local* result actually ran on. */
export type AiBackendKind = 'webnn' | 'webgpu' | 'wasm';

export interface AiRunRequest {
  task: AiTask;
  input: unknown;
  options?: Record<string, unknown>;
}

export interface AiRunResult {
  task: AiTask;
  output: unknown;
  /** Whether the result came from a local model, the edge provider, or neither. */
  source: AiSource;
  /** Backend the worker actually ran on, when `source === 'local'`. */
  backend?: AiBackendKind;
}

/**
 * The pluggable provider seam — "plug any API AI in".
 *
 * An `EdgeAiProvider` serves the tasks local models can't (the generative
 * tasks) and acts as the fallback when on-device inference is unavailable.
 * Any backend that can answer an {@link AiRunRequest} is a valid provider:
 * a Workers-AI call, an external HTTP API behind a shim, a self-hosted model.
 *
 * Contract: implementations MUST NOT throw. On any failure they return
 * `{ source: 'unavailable' }` so callers degrade gracefully — apps hide bonus
 * features rather than surface an error.
 */
export interface EdgeAiProvider {
  run(req: AiRunRequest): Promise<AiRunResult>;
}

/** Tasks that on-device (local) backends can serve. */
export const LOCAL_TASKS = ['classify', 'embed', 'sentiment', 'moderate', 'vision'] as const;
export type LocalTask = (typeof LOCAL_TASKS)[number];

/** Generative tasks that require an {@link EdgeAiProvider}. */
export const EDGE_TASKS = ['summarise', 'generate', 'translate'] as const;
export type EdgeTask = (typeof EDGE_TASKS)[number];

const LOCAL_SET: ReadonlySet<string> = new Set(LOCAL_TASKS);
const EDGE_SET: ReadonlySet<string> = new Set(EDGE_TASKS);

/** True for tasks an on-device backend can serve. Narrows the type. */
export function isLocalTask(task: string): task is LocalTask {
  return LOCAL_SET.has(task);
}

/** True for generative tasks that need an {@link EdgeAiProvider}. Narrows the type. */
export function isEdgeTask(task: string): task is EdgeTask {
  return EDGE_SET.has(task);
}

/** The full local-task list as a plain array (stable order). */
export function listLocalTasks(): readonly string[] {
  return [...LOCAL_TASKS];
}

/**
 * The safe default provider: every task resolves `unavailable` without
 * throwing. Use it wherever a real provider isn't (yet) configured so the
 * AI surface stays callable and apps degrade gracefully.
 */
export const unavailableEdgeProvider: EdgeAiProvider = {
  async run(req: AiRunRequest): Promise<AiRunResult> {
    return { task: req.task, output: null, source: 'unavailable' };
  },
};
