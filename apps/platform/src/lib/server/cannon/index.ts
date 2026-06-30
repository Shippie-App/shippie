/**
 * The Cannon — shared validation + helpers for the /api/cannon/* routes.
 *
 * Identity is the app-issued anonymous key (golazo playerKey idiom): the
 * showcase generates a UUID + a terrace handle client-side and sends both
 * with writes. The server never sees a platform session.
 */
import { json } from '@sveltejs/kit';
import type { D1Database, KVNamespace } from '@cloudflare/workers-types';
import { checkRateLimit, checkRateLimitDurable, clientKey } from '../wrapper/rate-limit';

export const CANNON_PREFIXES = [
  'NorthBank',
  'ClockEnd',
  'Highbury',
  'TheGun',
  'Emirates',
  'Ashburton',
  'Islington',
  'Arsenal',
] as const;

export const CANNON_SUFFIXES = [
  'Nelson',
  'Cyrus',
  'Charlie',
  'Henry',
  'Adams',
  'Bergkamp',
  'Vieira',
  'Pires',
  'Lauren',
  'Cole',
] as const;

export const THREADS = new Set(['MATCH', 'ANALYSIS', 'HISTORY', 'TRANSFERS', 'SEASON']);
export const MOODS = new Set(['buzzing', 'relieved', 'anxious', 'frustrated']);
export const PICKS = new Set(['W', 'D', 'L']);
export const REPORT_REASONS = new Set(['abuse', 'spam', 'off-topic', 'other']);

export const MAX_TEXT = 280;
export const LIST_LIMIT = 50;
export const COMPOSE_COOLDOWN_MS = 30_000;
/**
 * Distinct reporter IPs needed before a take auto-hides pending review. Keyed on
 * connecting IP (not the rotatable anonKey), so one actor clearing localStorage
 * to mint fresh keys still counts as a single reporter and can't auto-hide a take.
 */
export const REPORT_HIDE_THRESHOLD = 4;

/**
 * Server-side language gate for an anonymous public feed. Deliberately short:
 * slurs and direct-harm phrases only — banter and swearing-at-the-ref
 * territory stays a community matter (downvotes dim, reports hide).
 */
const BLOCKED_TERMS = [
  'nigger', 'nigga', 'faggot', 'tranny', 'paki', 'spastic', 'retard',
  'kill yourself', 'kys', 'rape',
];
const BLOCKED_RE = new RegExp(`(?:^|[^a-z])(?:${BLOCKED_TERMS.join('|')})(?:[^a-z]|$)`, 'i');

export function containsBlockedTerm(text: string): boolean {
  return BLOCKED_RE.test(text);
}

export const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

/**
 * Per-IP rate limit for the write routes. The 30s compose cooldown is keyed on
 * the app-issued anonKey, which a determined client can rotate by clearing
 * localStorage; this gate is keyed on the connecting IP, so abuse can't be
 * laundered through fresh keys. Per-minute token buckets — generous for a real
 * fan, ruinous for a script. Returns a 429 Response when exceeded, else null.
 */
export const CANNON_RATE_LIMITS: Record<string, number> = {
  take: 8, // composing takes — the highest-abuse vector
  vote: 80,
  report: 20,
  gauge: 40,
  prediction: 40,
  handle: 20, // availability checks + claims; generous for live typing, capped for scripts
  contribute: 6, // fan contributions (reports/vault-edits/glossary) — moderated, so paced low
};

export function cannonRateLimited(request: Request, bucket: keyof typeof CANNON_RATE_LIMITS): Response | null {
  const ip = clientKey(request);
  // No identifiable client (internal SSR, tests) → other gates still apply.
  // In production behind Cloudflare cf-connecting-ip is always present, so real
  // traffic is always limited.
  if (ip === 'local') return null;
  const rl = checkRateLimit({
    key: `cannon:${bucket}:${ip}`,
    limit: CANNON_RATE_LIMITS[bucket] ?? 30,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}

/**
 * Durable rate-limit for abuse-sensitive cannon buckets (`take`, `contribute`).
 *
 * Pattern: cheap in-memory fast-reject first, then KV durable counter for the
 * hard cross-isolate limit. Returns a 429 Response when exceeded, else null.
 * Callers MUST await this function.
 *
 * Only `take` and `contribute` are routed through the durable path — they are
 * the highest-abuse write vectors. Other cannon buckets (vote, report, gauge,
 * prediction, handle) remain on the fast in-memory limiter only.
 */
export async function cannonRateLimitedDurable(
  request: Request,
  bucket: keyof typeof CANNON_RATE_LIMITS,
  kv: KVNamespace,
): Promise<Response | null> {
  const ip = clientKey(request);
  if (ip === 'local') return null;

  // Cheap fast-reject (per-isolate).
  const fast = cannonRateLimited(request, bucket);
  if (fast !== null) return fast;

  // Durable KV counter — cross-isolate hard limit.
  const rl = await checkRateLimitDurable({
    kv,
    key: `cannon:${bucket}:${ip}`,
    limit: CANNON_RATE_LIMITS[bucket] ?? 30,
    windowMs: 60_000,
  });
  if (rl.ok) return null;
  return json(
    { error: 'rate-limited', retryAfterMs: rl.retryAfterMs },
    { status: 429, headers: { ...cors, 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) } },
  );
}

/** Handle must be exactly one pool prefix + one pool suffix. */
export function isValidHandle(handle: unknown): handle is string {
  if (typeof handle !== 'string') return false;
  return CANNON_PREFIXES.some(
    (pre) =>
      handle.startsWith(pre) &&
      (CANNON_SUFFIXES as readonly string[]).includes(handle.slice(pre.length)),
  );
}

export const MIN_HANDLE = 3;
export const MAX_HANDLE = 20;

/**
 * Normalize a chosen handle: trim ends, collapse internal whitespace to single
 * spaces. The normalized form is what we store and what uniqueness is keyed on
 * (lowercased), so "The  Gooner " and "the gooner" collide as intended.
 */
export function normalizeHandle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * A handle the server will accept on a write or a claim. Either a generated
 * pool handle, or a custom name: 3–20 chars, starting alphanumeric, then
 * letters/digits/space/underscore/hyphen, and clean of blocked terms. Custom
 * names get their uniqueness enforced separately at claim time.
 */
export function isAllowedHandle(handle: unknown): handle is string {
  if (typeof handle !== 'string') return false;
  if (isValidHandle(handle)) return true;
  const h = normalizeHandle(handle);
  if (h.length < MIN_HANDLE || h.length > MAX_HANDLE) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(h)) return false;
  if (containsBlockedTerm(h)) return false;
  return true;
}

/** App-issued anonymous key — UUID-shaped, never a session token. */
export function isValidAnonKey(key: unknown): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(key);
}

export function isValidMatchId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id);
}

// ── Fan contributions (shared submit store) ─────────────────────────────────

/**
 * The three fan-contribution paths that share the cannon_contributions store:
 * verified match reports, Vault corrections, and explain-it glossary entries.
 * Every contribution lands PENDING and is never shown publicly until verified.
 */
export const CONTRIBUTION_KINDS = ['match-report', 'vault-edit', 'glossary'] as const;
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export function isValidContributionKind(k: unknown): k is ContributionKind {
  return typeof k === 'string' && (CONTRIBUTION_KINDS as readonly string[]).includes(k);
}

/** Cap on the free-text subject reference (matchId / entryId / glossary term). */
export const MAX_SUBJECT_ID = 120;
/** Bounds on the contribution body — non-empty, but small enough to moderate. */
export const MAX_CONTRIBUTION_BODY = 1000;

export interface TakeRow {
  id: string;
  handle: string;
  thread: string;
  text: string;
  match_id?: string | null;
  parent_id?: string | null;
  up: number;
  down: number;
  created_at: number;
}

export interface PublicTake {
  id: string;
  handle: string;
  thread: string;
  text: string;
  matchId: string | null;
  parentId: string | null;
  up: number;
  createdAt: number;
  myVote: 'up' | null;
  replyCount?: number;
  replies?: PublicTake[];
}

interface PublicTakeExtras {
  replyCount?: number;
  replies?: PublicTake[];
}

export function publicTake(
  row: TakeRow,
  myVote: 'up' | null = null,
  extras: PublicTakeExtras = {},
): PublicTake {
  // NB: appreciation only — `up` is appreciations; `down` is retained in the
  // schema but never surfaced as a signal. No per-author tally is ever exposed.
  return {
    id: row.id,
    handle: row.handle,
    thread: row.thread,
    text: row.text,
    matchId: row.match_id ?? null,
    parentId: row.parent_id ?? null,
    up: row.up,
    createdAt: row.created_at,
    myVote,
    ...(extras.replyCount !== undefined ? { replyCount: extras.replyCount } : {}),
    ...(extras.replies !== undefined ? { replies: extras.replies } : {}),
  };
}

// ── Single-level replies ──────────────────────────────────────────────────────

/** How many replies ride inline on a top-level take in the list response. */
export const INLINE_REPLIES = 3;

export interface ParentRow {
  id: string;
  status: string;
  parent_id: string | null;
}

/**
 * A reply's parent must exist, be visible, and itself be top-level (single
 * level only — no reply-to-reply, which kills feud spirals and deep nesting).
 * Returns an error code string to reject with, or null when the parent is OK.
 */
export function parentRejection(parent: ParentRow | null): string | null {
  if (!parent) return 'invalid-parent';
  if (parent.status !== 'visible') return 'invalid-parent';
  if (parent.parent_id != null) return 'invalid-parent';
  return null;
}

/**
 * The redacted stub for a take hidden by COMMUNITY REPORTS — honest moderation:
 * the fan sees that a take was hidden and why, never its text or author.
 * Server-`removed` takes (slur gate) are not surfaced at all.
 */
export function publicReplyStub(row: { id: string; report_count?: number }) {
  return {
    id: row.id,
    status: 'hidden' as const,
    reason: 'reported' as const,
    reportCount: row.report_count ?? 0,
  };
}

// ── Match-lore lifecycle (archive + closed-thread guard) ────────────────────

/**
 * Is this match "in the book"? A match is closed to new posts once any of its
 * takes has been archived (the FT rollup stamps `archived_at` on all of them).
 * One cheap, index-backed (`match_id, archived_at`) existence check — it does
 * NOT read the lore feed. Used by the takes POST guard (§2.3).
 */
export async function matchIsClosed(db: D1Database, matchId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS closed FROM cannon_takes WHERE match_id = ?1 AND archived_at IS NOT NULL LIMIT 1')
    .bind(matchId)
    .first<{ closed: number }>();
  return row != null;
}

// ── Pile-on dampener (player protection) ────────────────────────────────────

export const DAMPENER = { windowMs: 600_000, threshold: 6, playerCooldownMs: 45_000 };

/**
 * The squad surnames the dampener watches for. v1 keeps this as a constant
 * seeded from the current squad; a later pass can source it from the squad feed.
 */
export const CANNON_PLAYER_NAMES = [
  'Raya', 'White', 'Saliba', 'Gabriel', 'Calafiori', 'Timber', 'Kiwior', 'Lewis-Skelly',
  'Rice', 'Ødegaard', 'Odegaard', 'Partey', 'Merino', 'Jorginho', 'Nwaneri',
  'Saka', 'Martinelli', 'Trossard', 'Havertz', 'Jesus', 'Nketiah', 'Sterling',
];

/**
 * Returns the surname of the single player drawing >= threshold mentions within
 * the window, else null. The signal a thread is turning into a pile-on so we can
 * slow it and reframe — never to hide anything.
 */
export function playerUnderHeat(
  recent: Array<{ text: string; created_at: number }>,
  playerNames: string[],
  now: number,
): string | null {
  const counts = new Map<string, number>();
  for (const t of recent) {
    if (now - t.created_at > DAMPENER.windowMs) continue;
    const lower = t.text.toLowerCase();
    for (const name of playerNames) {
      if (lower.includes(name.toLowerCase())) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  let top: string | null = null;
  let max = 0;
  for (const [name, n] of counts) {
    if (n > max) {
      max = n;
      top = name;
    }
  }
  return max >= DAMPENER.threshold ? top : null;
}
