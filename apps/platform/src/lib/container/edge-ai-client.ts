/**
 * Container — edge AI fallback client.
 *
 * The on-device AI worker (`ai-worker.ts`) can't serve the generative tasks
 * (summarise, generate, translate). `createAiWorkerClient` accepts an
 * `edgeFallback` for exactly those; this builds one that POSTs to the
 * platform's `/__shippie/ai` route, where the provider is resolved server-side
 * (Workers AI, an external API, etc.).
 *
 * Non-throwing by contract: any failure resolves `unavailable` so apps that
 * call AI opportunistically simply hide the bonus feature instead of erroring.
 */
import type { AiRunRequest, AiRunResult } from '@shippie/ai-contract';

export interface EdgeFallbackOptions {
  /** Endpoint to POST to. Default `/__shippie/ai`. */
  endpoint?: string;
  /** Injectable fetch for tests. Defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

function unavailable(task: AiRunRequest['task']): AiRunResult {
  return { task, output: null, source: 'unavailable' };
}

/**
 * Build the `edgeFallback` function passed to `createAiWorkerClient`. Returns
 * an `unavailable` result on any non-OK response, malformed body, or thrown
 * error — it never rejects.
 */
export function createHttpEdgeFallback(
  options: EdgeFallbackOptions = {},
): (req: AiRunRequest) => Promise<AiRunResult> {
  const endpoint = options.endpoint ?? '/__shippie/ai';
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  return async (req: AiRunRequest): Promise<AiRunResult> => {
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
      });
      if (!res.ok) return unavailable(req.task);
      const data = (await res.json()) as Partial<AiRunResult> | null;
      if (!data || typeof data !== 'object' || typeof data.source !== 'string') {
        return unavailable(req.task);
      }
      return { task: req.task, output: data.output ?? null, source: data.source };
    } catch {
      return unavailable(req.task);
    }
  };
}
