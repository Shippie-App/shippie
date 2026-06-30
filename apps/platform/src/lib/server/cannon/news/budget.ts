/**
 * The Cannon — daily AI-call cost guard + a metered gateway wrapper.
 *
 * The cron would otherwise summarise+verify every article on every tick — a
 * cost runaway (5-min × ~40 articles × 2 calls ≈ 23k calls/day). This enforces
 * a KV daily counter `cannon-news-ai-calls:{YYYY-MM-DD}` (TTL ~48h), checked +
 * incremented before EACH model call. When the cap is hit, further calls
 * short-circuit to a fail-closed result (empty summary / non-faithful verdict)
 * and the run logs `cap-reached` exactly once — so a budget exhaustion can only
 * ever HOLD stories, never publish or crash.
 */
import type { NewsGateway, RawCandidate } from './types';

/** Minimal KV surface used here (get/put with a TTL). */
export interface BudgetKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export const AI_CALLS_KEY_PREFIX = 'cannon-news-ai-calls:';
/** Default daily ceiling on model calls (summarise + verify each count once). */
export const DEFAULT_DAILY_AI_CALL_CAP = 600;
/** Counter TTL — comfortably past a day so the day's tally never resets early. */
const COUNTER_TTL_S = 48 * 60 * 60;

export function aiCallsKey(nowMs: number): string {
  return `${AI_CALLS_KEY_PREFIX}${new Date(nowMs).toISOString().slice(0, 10)}`;
}

/**
 * A spend ledger backed by KV. `tryConsume()` reserves one call against the cap,
 * returning false when the cap is already reached. NB: KV is not transactional,
 * so under concurrent ticks this is best-effort (a small overshoot is possible);
 * that's acceptable — the guard exists to stop runaway, not to bill to the cent.
 */
export class AiCallBudget {
  private remaining: number | null = null;
  private readonly key: string;

  constructor(
    private readonly kv: BudgetKv,
    private readonly cap: number,
    nowMs: number,
  ) {
    this.key = aiCallsKey(nowMs);
  }

  /** Load today's tally once, lazily. */
  private async load(): Promise<void> {
    if (this.remaining !== null) return;
    const raw = await this.kv.get(this.key);
    const used = raw ? Number.parseInt(raw, 10) || 0 : 0;
    this.remaining = Math.max(0, this.cap - used);
  }

  async tryConsume(): Promise<boolean> {
    await this.load();
    if ((this.remaining ?? 0) <= 0) return false;
    this.remaining = (this.remaining ?? 0) - 1;
    // Persist the new tally (best-effort; failures don't crash the run).
    try {
      await this.kv.put(this.key, String(this.cap - this.remaining), { expirationTtl: COUNTER_TTL_S });
    } catch {
      /* a KV write failure must never abort ingest */
    }
    return true;
  }
}

/**
 * Wrap a gateway so every summarise/verify first reserves budget. When the cap
 * is hit, summarise returns an empty body (HELD downstream) and verify returns a
 * non-faithful verdict (HELD) — both fail-closed. The `onCapReached` callback
 * fires the first time the cap blocks a call, for a single `cap-reached` log.
 */
export function meterGateway(
  gateway: NewsGateway,
  budget: AiCallBudget,
  onCapReached: () => void,
): NewsGateway {
  let capLogged = false;
  const note = () => {
    if (!capLogged) {
      capLogged = true;
      onCapReached();
    }
  };
  return {
    async summarise(candidate: RawCandidate) {
      if (!(await budget.tryConsume())) {
        note();
        return { title: candidate.title, body: '' };
      }
      return gateway.summarise(candidate);
    },
    async verify(summary, corroborating) {
      if (!(await budget.tryConsume())) {
        note();
        return { faithful: false, corroboratingSources: [], confidence: 0 };
      }
      return gateway.verify(summary, corroborating);
    },
  };
}
