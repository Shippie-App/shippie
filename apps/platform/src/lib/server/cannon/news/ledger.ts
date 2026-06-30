/**
 * The Cannon — AI usage ledger wrapper.
 *
 * The news gate calls `gateway.summarise()` + `gateway.verify()` per story
 * cluster, and the live gateway runs those prompts straight through Workers AI
 * (see gateway.ts) — bypassing the central AI router, so the spend was
 * invisible in /admin/ai. This wraps any `NewsGateway` so every real
 * summarise/verify call emits a usage record (the caller threads that record
 * into `ai_usage_events` via the router's `recordAiUsageEvent`).
 *
 * Pure w.r.t. the gateway: it only times the call, stringifies the in/out text
 * for token estimation, and forwards the recorder. The recorder is fail-safe —
 * any throw is swallowed so telemetry can never break ingest. Wrap this INSIDE
 * the budget meter (`meterGateway(ledgerGateway(base, rec), …)`) so capped
 * calls — which short-circuit without touching the model — are never recorded
 * as spend.
 */
import type { NewsGateway, RawCandidate } from './types';

export interface CannonNewsUsage {
  taskKey: 'summarise' | 'verify';
  /** The prompt text handed to the model (for input-token estimation). */
  inputText: string;
  /** The model's output text (for output-token estimation). */
  outputText: string;
  latencyMs: number;
  status: 'ok' | 'failed';
}

export type CannonNewsUsageRecorder = (usage: CannonNewsUsage) => void | Promise<void>;

async function safeRecord(record: CannonNewsUsageRecorder, usage: CannonNewsUsage): Promise<void> {
  try {
    await record(usage);
  } catch {
    // Observability must never break ingest.
  }
}

export function ledgerGateway(gateway: NewsGateway, record: CannonNewsUsageRecorder): NewsGateway {
  return {
    async summarise(candidate: RawCandidate) {
      const started = Date.now();
      const out = await gateway.summarise(candidate);
      await safeRecord(record, {
        taskKey: 'summarise',
        inputText: JSON.stringify({ title: candidate.title, text: candidate.text, source: candidate.sourceName }),
        outputText: JSON.stringify(out),
        latencyMs: Date.now() - started,
        // An empty body is the gateway's fail-closed signal (bad/blocked generation).
        status: out.body ? 'ok' : 'failed',
      });
      return out;
    },
    async verify(summary, corroborating) {
      const started = Date.now();
      const out = await gateway.verify(summary, corroborating);
      await safeRecord(record, {
        taskKey: 'verify',
        inputText: JSON.stringify({
          summary,
          reports: corroborating.map((c) => ({ source: c.sourceName, title: c.title, text: c.text })),
        }),
        outputText: JSON.stringify(out),
        latencyMs: Date.now() - started,
        status: 'ok',
      });
      return out;
    },
  };
}
