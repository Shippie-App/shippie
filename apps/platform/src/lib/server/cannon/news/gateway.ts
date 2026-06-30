/**
 * The Cannon — news gateway resolution + source ingestion (config-gated).
 *
 * LIVE BY DEFAULT (on-platform). The Worker binds Cloudflare Workers AI
 * (`[ai] binding = "AI"` in wrangler.toml), so `resolveNewsGateway` returns the
 * `env.AI` gateway and the cron step summarises + faithfulness-verifies real
 * candidates. There is no external key or egress, and the gate fails CLOSED, so
 * a fabrication can never publish even though the pipeline runs unattended.
 *
 * Precedence: an explicit operator HTTP gateway (`CANNON_NEWS_AI_URL` +
 * `CANNON_NEWS_AI_TOKEN`, mirroring `CANNON_FOOTBALL_API_TOKEN`) wins over the
 * binding when set — point it at a frontier verify Worker. Only when NEITHER the
 * HTTP secret NOR an `env.AI` binding is present does it fall to manual mode
 * (`null`), where the cron no-ops and the seeded/editorial news stays untouched.
 */
import type { NewsGateway, RawCandidate } from './types';
import { parseFeed } from './rss';
import { parseSources, type ConfiguredSource } from './sources';

/** The Workers-AI binding surface we use. `run(model, inputs)` → result. */
export interface WorkersAi {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface NewsGatewayEnv {
  /** Optional HTTP endpoint of an external summarise/verify service. */
  CANNON_NEWS_AI_URL?: string;
  /** Bearer token for the above endpoint. Both must be present for live mode. */
  CANNON_NEWS_AI_TOKEN?: string;
  /**
   * Cloudflare Workers AI binding (`[ai] binding = "AI"` in wrangler.toml).
   * When present (and no explicit HTTP gateway is set) this is the live
   * summarise/verify runtime — on-platform, no external key/egress.
   */
  AI?: WorkersAi;
  /** Newline/comma-separated list of source feed URLs. Absent → DEFAULT_SOURCES. */
  CANNON_NEWS_SOURCES?: string;
}

/**
 * The Workers-AI model. Llama-3.1-8b-instruct is adequate on BOTH passes
 * because the gate fails CLOSED — a weaker verifier only holds more stories, it
 * can never publish a fabrication. (If a frontier verify is ever wanted, point
 * CANNON_NEWS_AI_URL at a wrapper Worker; the HTTP path stays available.)
 */
export const CANNON_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct';

const SUMMARISE_SYSTEM =
  'You are a sports-desk sub-editor for an Arsenal fan app. Turn the report ' +
  'below into a concise daily-report card: a clear title and a 2–4 sentence body ' +
  'in your OWN words. State only what the report states. Invent NOTHING — no ' +
  'names, numbers, dates, quotes, injuries, fees, roles, or implications not ' +
  'present in the source. If the report is thin, keep the body thin. Output JSON ' +
  '{"title","body"} only.';

const VERIFY_SYSTEM =
  'You are a fact-checker. Given a candidate SUMMARY and the raw REPORTS it claims ' +
  'to be drawn from, decide: (1) is the summary FAITHFUL (every claim supported by ' +
  'at least one report, nothing invented)? (2) which named sources actually ' +
  'corroborate it? (3) a confidence 0..1. Output JSON ' +
  '{"faithful":bool,"corroboratingSources":string[],"confidence":number} only.';

/**
 * A thin HTTP-backed gateway. Posts {system,payload} to the configured endpoint
 * and expects JSON back. Deliberately conservative: any network/parse failure
 * yields a NON-faithful verdict (so the gate holds the story) rather than
 * throwing — a broken gateway must never publish, never crash the cron.
 */
function httpGateway(url: string, token: string, fetchImpl: typeof fetch = fetch): NewsGateway {
  async function call<T>(system: string, payload: unknown, fallback: T): Promise<T> {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ system, payload }),
      });
      if (!res.ok) return fallback;
      return (await res.json()) as T;
    } catch {
      return fallback;
    }
  }

  return {
    async summarise(candidate: RawCandidate) {
      const out = await call<{ title?: string; body?: string }>(
        SUMMARISE_SYSTEM,
        { title: candidate.title, text: candidate.text, source: candidate.sourceName },
        {},
      );
      // Never fabricate on a bad response: fall back to the candidate's own title
      // and an empty body (an empty body fails the schema's summary check, so it
      // can't accidentally publish).
      return { title: out.title ?? candidate.title, body: out.body ?? '' };
    },
    async verify(summary, corroborating) {
      const out = await call<{ faithful?: boolean; corroboratingSources?: string[]; confidence?: number }>(
        VERIFY_SYSTEM,
        {
          summary,
          reports: corroborating.map((c) => ({ source: c.sourceName, title: c.title, text: c.text })),
        },
        { faithful: false, corroboratingSources: [], confidence: 0 },
      );
      return {
        faithful: out.faithful === true,
        corroboratingSources: Array.isArray(out.corroboratingSources) ? out.corroboratingSources : [],
        confidence: typeof out.confidence === 'number' ? out.confidence : 0,
      };
    },
  };
}

/**
 * Best-effort JSON extraction from a model's text output. Llama-class models
 * sometimes wrap JSON in prose or a ```json fence; pull the first balanced
 * object. Returns null when nothing parseable is found (caller falls closed).
 */
function extractJson(text: string): Record<string, unknown> | null {
  if (typeof text !== 'string') return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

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

/**
 * A Workers-AI-backed gateway. Runs the EXISTING summarise/verify prompts
 * through `env.AI.run(model, …)`. Deliberately conservative: any AI/parse
 * failure yields a NON-faithful verdict / empty body (so the gate HOLDS the
 * story) rather than throwing — fail-closed, identical to the HTTP path.
 */
export function aiGateway(ai: WorkersAi, model: string = CANNON_AI_MODEL): NewsGateway {
  async function run(system: string, user: string): Promise<Record<string, unknown> | null> {
    try {
      const out = await ai.run(model, {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      });
      return extractJson(aiResponseText(out));
    } catch {
      return null;
    }
  }

  return {
    async summarise(candidate: RawCandidate) {
      const user = JSON.stringify({
        title: candidate.title,
        text: candidate.text,
        source: candidate.sourceName,
      });
      const out = await run(SUMMARISE_SYSTEM, user);
      // Fail-closed: a bad response yields an empty body, which fails the
      // schema's non-empty-summary check downstream — it can never publish.
      const title = typeof out?.title === 'string' ? out.title : candidate.title;
      const body = typeof out?.body === 'string' ? out.body : '';
      return { title, body };
    },
    async verify(summary, corroborating) {
      const user = JSON.stringify({
        summary,
        reports: corroborating.map((c) => ({ source: c.sourceName, title: c.title, text: c.text })),
      });
      const out = await run(VERIFY_SYSTEM, user);
      return {
        faithful: out?.faithful === true,
        corroboratingSources: Array.isArray(out?.corroboratingSources)
          ? (out!.corroboratingSources as unknown[]).filter((s): s is string => typeof s === 'string')
          : [],
        confidence: typeof out?.confidence === 'number' ? (out.confidence as number) : 0,
      };
    },
  };
}

/**
 * Resolve a gateway, or `null` for manual mode. Precedence:
 *   1. An explicit HTTP gateway (`CANNON_NEWS_AI_URL` + token) — lets an
 *      operator point at a frontier verify Worker.
 *   2. The Cloudflare Workers-AI binding (`env.AI`) — the on-platform default.
 *   3. `null` (manual mode) when neither is configured.
 */
export function resolveNewsGateway(
  env: NewsGatewayEnv,
  fetchImpl: typeof fetch = fetch,
): NewsGateway | null {
  if (env.CANNON_NEWS_AI_URL && env.CANNON_NEWS_AI_TOKEN) {
    return httpGateway(env.CANNON_NEWS_AI_URL, env.CANNON_NEWS_AI_TOKEN, fetchImpl);
  }
  if (env.AI && typeof (env.AI as WorkersAi).run === 'function') {
    return aiGateway(env.AI as WorkersAi);
  }
  // No AI runtime configured → manual-mode by default (no-op, never fabricates).
  return null;
}

/** Recency window for ingested candidates (~72h). Older items are dropped. */
export const CANDIDATE_WINDOW_MS = 72 * 60 * 60 * 1000;

/** A stable id for a feed item: prefer the feed guid/link, else hash title+source. */
function candidateId(source: ConfiguredSource, guid: string | undefined, link: string | undefined, title: string): string {
  const basis = guid || link || `${source.name}:${title}`;
  // FNV-1a — deterministic, dependency-free.
  let h = 0x811c9dc5;
  for (let i = 0; i < basis.length; i++) {
    h ^= basis.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `cnn-${(h >>> 0).toString(16)}`;
}

const BROAD_FOOTBALL_SOURCE_NAMES = new Set(['BBC Football', 'The Guardian Football', 'Sky Sports']);
const CANNON_RELEVANCE_RE =
  /\b(arsenal|gunners?|arteta|saka|rice|odegaard|ødegaard|saliba|gabriel|raya|havertz|jesus|martinelli|trossard|timber|ben\s+white|calafiori|merino|nwaneri|dowman|gyokeres|gyökeres|emirates)\b/i;

function isBroadFootballSource(source: ConfiguredSource): boolean {
  if (BROAD_FOOTBALL_SOURCE_NAMES.has(source.name)) return true;
  return /feeds\.bbci\.co\.uk\/sport\/football\/rss|theguardian\.com\/football\/rss|skysports\.com\/rss\/12040/i.test(source.url);
}

function isRelevantCandidate(source: ConfiguredSource, title: string, text: string): boolean {
  if (!isBroadFootballSource(source)) return true;
  return CANNON_RELEVANCE_RE.test(`${title} ${text}`);
}

/**
 * Fetch raw candidates from the configured source list (or DEFAULT_SOURCES).
 * For each feed: fetch → parse RSS/Atom → normalise to `{id, sourceName, url,
 * title, text, publishedAt}` → window to the last ~72h. Resilient: a dead/slow
 * feed is caught and skipped (one bad feed must never fail the whole run). The
 * result is deduped by candidate id. Fabricates nothing — every field comes
 * verbatim from the feed XML.
 */
export async function fetchCandidates(
  env: NewsGatewayEnv,
  deps: { fetchImpl?: typeof fetch; nowMs?: number; timeoutMs?: number } = {},
): Promise<RawCandidate[]> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();
  const timeoutMs = deps.timeoutMs ?? 8000;
  const sources = parseSources(env.CANNON_NEWS_SOURCES);
  if (sources.length === 0) return [];

  const perFeed = await Promise.all(
    sources.map(async (source): Promise<RawCandidate[]> => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let xml: string;
        try {
          const res = await fetchImpl(source.url, {
            headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
            signal: controller.signal,
          });
          if (!res.ok) return [];
          xml = await res.text();
        } finally {
          clearTimeout(timer);
        }
        const items = parseFeed(xml);
        const out: RawCandidate[] = [];
        for (const item of items) {
          const text = item.description || item.title;
          if (!item.title && !text) continue;
          const title = item.title || text.slice(0, 120);
          if (!isRelevantCandidate(source, title, text)) continue;
          const publishedMs = item.pubDate ? Date.parse(item.pubDate) : NaN;
          // Window to recent. Items with no/unparseable date are kept (treated
          // as "now") so a feed that omits dates still contributes.
          if (!Number.isNaN(publishedMs) && nowMs - publishedMs > CANDIDATE_WINDOW_MS) continue;
          out.push({
            id: candidateId(source, item.guid, item.link, item.title),
            sourceName: source.name,
            url: item.link,
            title,
            text,
            publishedAt: Number.isNaN(publishedMs)
              ? new Date(nowMs).toISOString()
              : new Date(publishedMs).toISOString(),
          });
        }
        return out;
      } catch {
        // A dead/slow/aborted feed contributes nothing; the run continues.
        return [];
      }
    }),
  );

  // Flatten + dedupe by id (same item surfaced twice → keep first).
  const seen = new Set<string>();
  const candidates: RawCandidate[] = [];
  for (const list of perFeed) {
    for (const c of list) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      candidates.push(c);
    }
  }
  return candidates;
}
