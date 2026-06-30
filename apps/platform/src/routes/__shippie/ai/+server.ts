/**
 * `/__shippie/ai` — the edge AI endpoint.
 *
 * The container's local AI worker posts *generative* tasks (summarise,
 * generate, translate) here when on-device models can't serve them. The
 * provider is resolved per-request from the environment (external HTTP shim →
 * Workers AI → unavailable), so any backend can be plugged in without touching
 * this route. Fail-closed: malformed input or a missing provider yields an
 * `unavailable` result, never a 5xx.
 *
 * Local tasks are deliberately rejected here — they belong on-device.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isEdgeTask, type AiRunRequest, type AiTask } from '@shippie/ai-contract';
import { resolveEdgeAiProvider, type EdgeAiEnv } from '$lib/server/ai/edge-provider';
import { recordAiUsageEvent } from '$lib/server/ai/router';

function readRequest(body: unknown): AiRunRequest | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  // Only generative (edge) tasks are served here; local tasks stay on-device.
  if (typeof b.task !== 'string' || !isEdgeTask(b.task)) return null;
  const options =
    b.options && typeof b.options === 'object' && !Array.isArray(b.options)
      ? (b.options as Record<string, unknown>)
      : undefined;
  return { task: b.task as AiTask, input: b.input, options };
}

/**
 * Best-effort first-party slug for usage attribution. Prefers an explicit
 * `appId`/`appSlug` in the (already-parsed) request body, else parses a
 * `/run/<slug>` or `/__shippie-run/<slug>` referer. Defaults to 'shippie'.
 * Mirrors the spirit of hooks.server.ts `inferFirstPartyRuntimeSlug` without
 * coupling to its private internals.
 */
function inferAppSlug(body: unknown, request: Request): string {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const direct = b.appId ?? b.appSlug ?? b.app;
  if (typeof direct === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(direct)) return direct;
  const referer = request.headers.get('referer') ?? request.headers.get('referrer');
  if (referer) {
    try {
      const path = new URL(referer).pathname;
      const m = /^\/(?:__shippie-run|run)\/([^/]+)(?:\/|$)/.exec(path);
      if (m?.[1]) return decodeURIComponent(m[1]);
    } catch {
      // ignore malformed referer
    }
  }
  return 'shippie';
}

export const POST: RequestHandler = async ({ request, platform }) => {
  const env = (platform?.env ?? {}) as EdgeAiEnv;

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const req = readRequest(body);
  if (!req) {
    // Bad/unsupported request: fail-closed with an unavailable result.
    return json(
      { task: 'generate', output: null, source: 'unavailable' },
      { status: 400 },
    );
  }

  const provider = resolveEdgeAiProvider(env);
  const started = Date.now();
  const result = await provider.run(req);

  // Record showcase EDGE AI spend into the central ledger so it surfaces in
  // /admin/ai (device-local AI stays untracked — correct). Best-effort and
  // table-missing-safe: recordUsage swallows errors, so an observability write
  // never alters the AI response.
  try {
    const db = (platform?.env as { DB?: unknown } | undefined)?.DB;
    if (db) {
      await recordAiUsageEvent(
        { DB: db as Parameters<typeof recordAiUsageEvent>[0]['DB'] },
        {
          appSlug: inferAppSlug(body, request),
          featureKey: 'edge',
          taskKey: req.task,
          providerId: env.SHIPPIE_AI_URL && env.SHIPPIE_AI_TOKEN ? 'shippie-http' : 'cloudflare-workers-ai',
          status: result.source === 'edge' ? 'ok' : 'unavailable',
          inputText: typeof req.input === 'string' ? req.input : JSON.stringify(req.input ?? ''),
          outputText: typeof result.output === 'string' ? result.output : '',
          latencyMs: Date.now() - started,
        },
      );
    }
  } catch {
    // tracking must never break the AI response
  }

  return json(result);
};
