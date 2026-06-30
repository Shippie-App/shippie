/**
 * Community data client for the Terrace, the Gauge, and match predictions.
 * Online it talks to the platform routes (/api/cannon/*); offline it degrades
 * to the last-good localStorage snapshot, then to the seeded launch takes.
 * Writes are optimistic; the server is the tie-breaker on the next fetch.
 */
import { SEED_TAKES } from '../data/takes-seed';
import { getAnonKey, isValidCustomHandle, normalizeHandle, storeHandle } from './handle';
import { markParticipated } from './participation';
import { queueWrite } from './outbox';
import type {
  GaugeSummary,
  Mood,
  PredictionPick,
  PredictionSummary,
  ReportReason,
  Take,
  TakeStub,
  Thread,
  VoteDir,
} from './types';

// Same-origin in production; the platform dev server in development.
export const API_BASE = import.meta.env.DEV ? 'http://localhost:4101' : '';

const TAKES_CACHE = 'cannon_takes_cache';
const GAUGE_CACHE = 'cannon_gauge_cache';
const LOCAL_TAKES = 'cannon_local_takes';
const PREDICT_CACHE = 'cannon_predict_cache';

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full / private mode */
  }
}

// ── Takes ────────────────────────────────────────────────────────────────────

/** Takes composed while offline, replayed into view until the API confirms. */
function localTakes(): Take[] {
  return readJSON<Take[]>(LOCAL_TAKES) ?? [];
}

export function fallbackTakes(): Take[] {
  const cached = readJSON<Take[]>(TAKES_CACHE);
  const base = cached ?? SEED_TAKES;
  const seen = new Set(base.map((t) => t.id));
  return [...localTakes().filter((t) => !seen.has(t.id)), ...base];
}

export interface TakesResult {
  takes: Take[];
  stubs: TakeStub[];
  dampener: { player: string } | null;
  online: boolean;
}

export async function fetchTakes(matchId?: string | null): Promise<TakesResult> {
  try {
    const match = matchId ? `&match=${encodeURIComponent(matchId)}` : '';
    const res = await fetch(`${API_BASE}/api/cannon/takes?anonKey=${getAnonKey()}${match}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const body = (await res.json()) as { takes: Array<Take | TakeStub>; dampener?: { player: string } };
      if (Array.isArray(body.takes)) {
        const stubs = body.takes.filter((t): t is TakeStub => (t as TakeStub).status === 'hidden');
        const visible = body.takes.filter((t): t is Take => (t as TakeStub).status !== 'hidden');
        // Match-scoped fetches don't clobber the general cache.
        if (!matchId) writeJSON(TAKES_CACHE, visible);
        // Server now owns anything it returned; drop confirmed local copies.
        const serverTexts = new Set(visible.map((t) => `${t.handle}:${t.text}`));
        const pending = localTakes().filter((t) => !serverTexts.has(`${t.handle}:${t.text}`));
        if (!matchId) writeJSON(LOCAL_TAKES, pending);
        const localForView = matchId ? pending.filter((t) => t.matchId === matchId) : pending;
        return { takes: [...localForView, ...visible], stubs, dampener: body.dampener ?? null, online: true };
      }
    }
  } catch {
    /* offline or blocked */
  }
  const all = fallbackTakes();
  return {
    takes: matchId ? all.filter((t) => t.matchId === matchId) : all,
    stubs: [],
    dampener: null,
    online: false,
  };
}

/** Delete your own take. Server authorises by anonKey (handles aren't proof). */
export async function deleteTake(takeId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/cannon/takes`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ takeId, anonKey: getAnonKey() }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The full reply list for one take (the "+N added" drawer). */
export async function fetchReplies(parentId: string): Promise<Take[]> {
  try {
    const res = await fetch(
      `${API_BASE}/api/cannon/takes?parent=${encodeURIComponent(parentId)}&anonKey=${getAnonKey()}`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const body = (await res.json()) as { replies: Take[] };
      if (Array.isArray(body.replies)) return body.replies;
    }
  } catch {
    /* offline — the inlined replies stand */
  }
  return [];
}

/**
 * Persist a composed take. The caller shows `optimistic` instantly; this
 * trades it for the server's copy when online, or stores it for replay
 * when offline. A `blocked` result means the server's language gate said no.
 */
/** Why the server refused a take (it was reached, but said no) — distinct from
 *  offline. `closed` = the match is in the book; `cooldown`/`rate-limited` =
 *  posting too fast; `error` = anything else. None of these persist locally. */
export type TakeRejection = 'closed' | 'cooldown' | 'rate-limited' | 'error';

export async function postTake(
  optimistic: Take,
): Promise<{ take: Take; online: boolean; blocked?: boolean; rejected?: TakeRejection }> {
  const payload = {
    handle: optimistic.handle,
    thread: optimistic.thread,
    text: optimistic.text,
    matchId: optimistic.matchId,
    parentId: optimistic.parentId ?? undefined,
    anonKey: getAnonKey(),
  };
  try {
    const res = await fetch(`${API_BASE}/api/cannon/takes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const body = (await res.json()) as { take: Take };
      if (optimistic.matchId) markParticipated(optimistic.matchId);
      return { take: body.take, online: true };
    }
    // The server was REACHED but refused — never persist locally (that would
    // strand a phantom take the server rejected). Map the status to a reason.
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status === 400 && body?.error === 'blocked-language') {
      return { take: optimistic, online: true, blocked: true };
    }
    const rejected: TakeRejection =
      res.status === 409 ? 'closed' : res.status === 429 ? 'cooldown' : 'error';
    return { take: optimistic, online: true, rejected };
  } catch {
    /* TRUE offline — keep for display AND queue the real POST for replay */
    queueWrite({ kind: 'take', body: payload, ts: Date.now() });
    writeJSON(LOCAL_TAKES, [optimistic, ...localTakes()]);
    return { take: optimistic, online: false };
  }
}

export function buildTake(
  handle: string,
  thread: Thread,
  text: string,
  matchId: string | null = null,
  parentId: string | null = null,
): Take {
  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    handle,
    thread,
    text,
    matchId,
    parentId,
    up: 0,
    createdAt: Date.now(),
    myVote: null,
  };
}

/**
 * Toggle appreciation on a take. One positive signal — `on` true appreciates,
 * false clears it. No downvote exists. Returns the new count, or null offline.
 */
export async function appreciate(takeId: string, on: boolean): Promise<{ up: number; myVote: VoteDir } | null> {
  try {
    const res = await fetch(`${API_BASE}/api/cannon/votes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ takeId, anonKey: getAnonKey(), dir: on ? 'up' : null }),
    });
    if (res.ok) {
      const body = (await res.json()) as { up: number; myVote: VoteDir };
      return { up: body.up, myVote: body.myVote };
    }
  } catch {
    /* offline — optimistic state stands; appreciation isn't queued (low stakes) */
  }
  return null;
}

export async function postReport(takeId: string, reason: ReportReason): Promise<{ ok: boolean; hidden: boolean }> {
  try {
    const res = await fetch(`${API_BASE}/api/cannon/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ takeId, anonKey: getAnonKey(), reason }),
    });
    if (res.ok) return (await res.json()) as { ok: boolean; hidden: boolean };
  } catch {
    /* offline — local hide already happened; replay the report when back */
    queueWrite({ kind: 'report', body: { takeId, anonKey: getAnonKey(), reason }, ts: Date.now() });
  }
  return { ok: false, hidden: false };
}

// ── Handle (editable name) ─────────────────────────────────────────────────────

/** Is this name still free? Online check; offline we optimistically allow it. */
export async function checkHandle(name: string): Promise<{ available: boolean }> {
  if (!isValidCustomHandle(name)) return { available: false };
  try {
    const res = await fetch(
      `${API_BASE}/api/cannon/handle?handle=${encodeURIComponent(normalizeHandle(name))}&anonKey=${getAnonKey()}`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const body = (await res.json()) as { available?: boolean };
      return { available: body.available !== false };
    }
  } catch {
    /* offline — let the claim be the real gate */
  }
  return { available: true };
}

/**
 * Claim a new name. On success the handle is stored locally and returned.
 * `taken` means another fan already has it; `invalid` means it failed the
 * format/profanity gate. Offline we can't guarantee uniqueness, so we refuse.
 */
export async function claimHandle(
  name: string,
): Promise<{ ok: true; handle: string } | { ok: false; error: 'taken' | 'invalid' | 'offline' }> {
  if (!isValidCustomHandle(name)) return { ok: false, error: 'invalid' };
  try {
    const res = await fetch(`${API_BASE}/api/cannon/handle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ anonKey: getAnonKey(), handle: normalizeHandle(name) }),
    });
    if (res.ok) {
      const body = (await res.json()) as { handle: string };
      storeHandle(body.handle);
      return { ok: true, handle: body.handle };
    }
    if (res.status === 409) return { ok: false, error: 'taken' };
    return { ok: false, error: 'invalid' };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

// ── Gauge ────────────────────────────────────────────────────────────────────

export const GAUGE_EMPTY: GaugeSummary = {
  avg: null,
  count: 0,
  moods: { buzzing: 0, relieved: 0, anxious: 0, frustrated: 0 },
  mine: null,
};

export function fallbackGauge(matchId?: string): GaugeSummary {
  return readJSON<GaugeSummary>(matchId ? `${GAUGE_CACHE}:${matchId}` : GAUGE_CACHE) ?? GAUGE_EMPTY;
}

export async function fetchGauge(matchId: string): Promise<{ gauge: GaugeSummary; online: boolean }> {
  try {
    const res = await fetch(
      `${API_BASE}/api/cannon/gauge?match=${matchId}&anonKey=${getAnonKey()}`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const body = (await res.json()) as GaugeSummary;
      if (typeof body.count === 'number') {
        writeJSON(`${GAUGE_CACHE}:${matchId}`, body);
        return { gauge: body, online: true };
      }
    }
  } catch {
    /* offline */
  }
  return { gauge: fallbackGauge(matchId), online: false };
}

export async function postGauge(
  matchId: string,
  patch: { rating?: number | null; mood?: Mood | null; moment?: string | null },
): Promise<GaugeSummary | null> {
  try {
    const res = await fetch(`${API_BASE}/api/cannon/gauge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchId, anonKey: getAnonKey(), ...patch }),
    });
    if (res.ok) {
      const body = (await res.json()) as GaugeSummary;
      writeJSON(`${GAUGE_CACHE}:${matchId}`, body);
      markParticipated(matchId);
      return body;
    }
  } catch {
    /* offline — optimistic stands locally; replay the upsert when back */
    queueWrite({ kind: 'gauge', matchId, body: { matchId, anonKey: getAnonKey(), ...patch }, ts: Date.now() });
  }
  return null;
}

// ── Predictions ──────────────────────────────────────────────────────────────

export const PREDICTION_EMPTY: PredictionSummary = {
  counts: { W: 0, D: 0, L: 0 },
  total: 0,
  confidence: null,
  mine: null,
};

export function fallbackPrediction(matchId?: string): PredictionSummary {
  return readJSON<PredictionSummary>(matchId ? `${PREDICT_CACHE}:${matchId}` : PREDICT_CACHE) ?? PREDICTION_EMPTY;
}

export async function fetchPrediction(matchId: string): Promise<{ prediction: PredictionSummary; online: boolean }> {
  try {
    const res = await fetch(
      `${API_BASE}/api/cannon/predictions?match=${matchId}&anonKey=${getAnonKey()}`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const body = (await res.json()) as PredictionSummary;
      if (body && typeof body.total === 'number') {
        writeJSON(`${PREDICT_CACHE}:${matchId}`, body);
        return { prediction: body, online: true };
      }
    }
  } catch {
    /* offline */
  }
  return { prediction: fallbackPrediction(matchId), online: false };
}

export async function postPrediction(
  matchId: string,
  pick: PredictionPick | null,
): Promise<PredictionSummary | null> {
  try {
    const res = await fetch(`${API_BASE}/api/cannon/predictions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchId, anonKey: getAnonKey(), pick }),
    });
    if (res.ok) {
      const body = (await res.json()) as PredictionSummary;
      writeJSON(`${PREDICT_CACHE}:${matchId}`, body);
      markParticipated(matchId);
      return body;
    }
  } catch {
    /* offline — replay the pick when back online */
    queueWrite({ kind: 'prediction', matchId, body: { matchId, anonKey: getAnonKey(), pick }, ts: Date.now() });
  }
  return null;
}

// ── Contributions ─────────────────────────────────────────────────────────────

export type ContributionKind = 'vault-edit' | 'glossary';

export interface Contribution {
  id: string;
  kind: ContributionKind;
  subjectId: string;
  body: string;
  status: 'pending' | 'verified' | 'rejected';
  createdAt: string;
  mine?: boolean;
}

const MAX_CONTRIBUTION = 1000;

/**
 * Submit a fan contribution (match report, vault correction, etc.). No
 * optimistic publish — submissions are held for review before going public.
 * TRUE offline returns {ok:false,rejected:'error'} and is never silently
 * queued: contributions need reviewer context, not a replay loop.
 */
export async function submitContribution(
  kind: ContributionKind,
  subjectId: string,
  body: string,
): Promise<{ ok: boolean; rejected?: 'empty' | 'too-long' | 'rate-limited' | 'error' }> {
  const trimmed = body.trim().slice(0, MAX_CONTRIBUTION);
  if (!trimmed) return { ok: false, rejected: 'empty' };
  try {
    const res = await fetch(`${API_BASE}/api/cannon/contribute`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, subjectId, anonKey: getAnonKey(), body: trimmed }),
    });
    if (res.ok) return { ok: true };
    if (res.status === 429) return { ok: false, rejected: 'rate-limited' };
    // 400 with various error codes
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    if (errBody?.error === 'body-too-long') return { ok: false, rejected: 'too-long' };
    if (errBody?.error === 'empty-body') return { ok: false, rejected: 'empty' };
    return { ok: false, rejected: 'error' };
  } catch {
    /* TRUE offline — no silent queue; the UI shows an offline-safe notice */
    return { ok: false, rejected: 'error' };
  }
}

/**
 * Fetch contributions for a subject. Passes anonKey so the caller sees their
 * own pending rows (tagged mine:true). Returns [] on any error / offline.
 * Only verified rows are visible to others; mine:true rows may be pending.
 */
export async function fetchContributions(
  kind: ContributionKind,
  subjectId: string,
): Promise<Contribution[]> {
  try {
    const res = await fetch(
      `${API_BASE}/api/cannon/contribute?kind=${encodeURIComponent(kind)}&subject=${encodeURIComponent(subjectId)}&anonKey=${getAnonKey()}`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const body = (await res.json()) as { contributions: Contribution[] };
      if (Array.isArray(body.contributions)) return body.contributions;
    }
  } catch {
    /* offline — return empty; absence is handled gracefully by callers */
  }
  return [];
}
