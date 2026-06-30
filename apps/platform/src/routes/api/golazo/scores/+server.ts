/**
 * GET    /api/golazo/scores?game=penalty -> { scores: [{name,score,at}] } (top 50)
 * POST   /api/golazo/scores {game,name,playerKey,score,picks?} -> upserts row
 * DELETE /api/golazo/scores {playerKey,game?} -> removes opted-out rows
 * PATCH  /api/golazo/scores {game:"lastman",live:[...]} -> recomputes survivor board
 *         Requires an admin session or GOLAZO_REFRESH_TOKEN in production.
 *
 * The worldwide leaderboard for the Golazo arcade games. Backed by the existing
 * CACHE KV binding (one key per game). Offline-safe on the client: the showcase
 * (leaderboard.ts) degrades to the local board when this is unreachable.
 *
 * To switch the games global:
 *   1. Deploy the platform (this route ships with it).
 *   2. Set GLOBAL_LEADERBOARD_URL in apps/showcase-golazo/src/lib/leaderboard.ts
 *      to "https://shippie.app/api/golazo/scores".
 *   3. Add "shippie.app" to allowed_connect_domains in apps/showcase-golazo/shippie.json.
 */
import { json } from "@sveltejs/kit";
import type { D1Database, KVNamespace } from "@cloudflare/workers-types";
import type { RequestHandler } from "./$types";
import { authenticateBearer } from "$server/auth/cli-auth";

const GAMES = new Set(["penalty", "keepy", "god", "lastman"]);
const MAX = 50;

interface Entry {
  name: string;
  score: number;
  at: number;
  playerKey?: string;
  picks?: LastManPick[];
}

interface LastManPick {
  day: string;
  fixtureId: string;
  teamId: string;
  at: number;
}

interface LiveScore {
  matchId: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  status: "upcoming" | "live" | "ft";
}

interface GolazoEnv extends Record<string, unknown> {
  CACHE?: KVNamespace;
  DB?: D1Database;
  SHIPPIE_ENV?: string;
  GOLAZO_REFRESH_TOKEN?: string;
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "authorization,content-type,x-golazo-refresh-token",
};

function key(game: string): string {
  return `golazo:lb:${game}`;
}

async function readBoard(kv: KVNamespace, game: string): Promise<Entry[]> {
  const raw = await kv.get(key(game));
  if (!raw) return [];
  try {
    return normalizeBoard(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function writeBoard(kv: KVNamespace, game: string, board: Entry[]): Promise<Entry[]> {
  const top = rank(board).slice(0, MAX);
  await kv.put(key(game), JSON.stringify(top));
  return top;
}

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

export const GET: RequestHandler = async ({ url, platform }) => {
  const kv = platform?.env?.CACHE as KVNamespace | undefined;
  const game = url.searchParams.get("game") ?? "";
  if (!kv || !GAMES.has(game)) return json({ scores: [] }, { headers: cors });
  const scores = (await readBoard(kv, game)).map(toPublicEntry);
  return json({ scores }, { headers: cors });
};

export const POST: RequestHandler = async ({ request, platform }) => {
  const kv = platform?.env?.CACHE as KVNamespace | undefined;
  if (!kv) return json({ scores: [] }, { headers: cors });

  let body: { game?: string; name?: string; playerKey?: string; score?: unknown; picks?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, { status: 400, headers: cors });
  }

  const game = String(body.game ?? "");
  const name = String(body.name ?? "").trim().slice(0, 24) || "Anon";
  const score = Math.floor(Number(body.score));
  if (!GAMES.has(game) || !Number.isFinite(score) || score <= 0 || score > 100000) {
    return json({ error: "invalid_score" }, { status: 400, headers: cors });
  }

  const playerKey = cleanPlayerKey(body.playerKey);
  const board = await readBoard(kv, game);
  const next = playerKey ? board.filter((entry) => entry.playerKey !== playerKey) : [...board];
  next.push({
    name,
    score,
    at: Date.now(),
    ...(playerKey ? { playerKey } : {}),
    ...(game === "lastman" ? { picks: normalizePicks(body.picks) } : {}),
  });
  const top = await writeBoard(kv, game, next);

  return json({ scores: top.map(toPublicEntry) }, { headers: cors });
};

export const DELETE: RequestHandler = async ({ request, platform }) => {
  const kv = platform?.env?.CACHE as KVNamespace | undefined;
  if (!kv) return json({ scores: [] }, { headers: cors });

  let body: { playerKey?: string; game?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, { status: 400, headers: cors });
  }

  const playerKey = cleanPlayerKey(body.playerKey);
  const game = body.game ? String(body.game) : "";
  if (!playerKey) return json({ error: "missing_player_key" }, { status: 400, headers: cors });
  if (game && !GAMES.has(game)) return json({ error: "invalid_game" }, { status: 400, headers: cors });

  const games = game ? [game] : [...GAMES];
  let responseScores: Entry[] = [];
  for (const boardGame of games) {
    const board = await readBoard(kv, boardGame);
    const next = board.filter((entry) => entry.playerKey !== playerKey);
    const top = await writeBoard(kv, boardGame, next);
    if (boardGame === game) responseScores = top;
  }

  return json({ scores: responseScores.map(toPublicEntry) }, { headers: cors });
};

export const PATCH: RequestHandler = async ({ request, platform, locals }) => {
  const env = platform?.env as GolazoEnv | undefined;
  const kv = env?.CACHE;
  if (!kv) return json({ scores: [] }, { headers: cors });
  const authError = await requireRefreshAuthorization(request, env, locals);
  if (authError) return authError;

  let body: { game?: string; live?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, { status: 400, headers: cors });
  }
  if (body.game !== "lastman") {
    return json({ error: "invalid_game" }, { status: 400, headers: cors });
  }

  const live = normalizeLiveScores(body.live);
  const board = await readBoard(kv, "lastman");
  const recomputed = board
    .map((entry) => recomputeLastManEntry(entry, live))
    .filter((entry): entry is Entry => Boolean(entry));
  const top = await writeBoard(kv, "lastman", recomputed);

  return json({ scores: top.map(toPublicEntry) }, { headers: cors });
};

function toPublicEntry(entry: Entry): Omit<Entry, "playerKey" | "picks"> & { source: "global" } {
  return {
    name: entry.name,
    score: entry.score,
    at: entry.at,
    source: "global",
  };
}

async function requireRefreshAuthorization(
  request: Request,
  env: GolazoEnv | undefined,
  locals: { user?: { isAdmin?: boolean } | null } | undefined,
): Promise<Response | null> {
  if (locals?.user?.isAdmin) return null;
  const expected = env?.GOLAZO_REFRESH_TOKEN?.trim() ?? "";
  const presented = refreshTokenFromRequest(request);
  if (expected && constantTimeEqual(presented, expected)) return null;
  if (await isAdminBearer(request, env?.DB)) return null;
  if (!expected && env?.SHIPPIE_ENV !== "production") {
    return null;
  }
  return json({ error: "unauthorized" }, { status: 401, headers: cors });
}

function refreshTokenFromRequest(request: Request): string {
  const direct = request.headers.get("x-golazo-refresh-token")?.trim();
  if (direct) return direct;
  const auth = request.headers.get("authorization")?.trim() ?? "";
  return auth.replace(/^Bearer\s+/i, "").trim();
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function isAdminBearer(request: Request, db: D1Database | undefined): Promise<boolean> {
  if (!db) return false;
  const auth = await authenticateBearer(request.headers.get("authorization"), db);
  if (!auth) return false;
  const row = await db
    .prepare("SELECT is_admin FROM users WHERE id = ? LIMIT 1")
    .bind(auth.userId)
    .first<{ is_admin: number }>();
  return Boolean(row?.is_admin);
}

function normalizeBoard(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((entry) => ({
      name: cleanName(entry.name),
      score: Math.floor(Number(entry.score)),
      at: Number(entry.at) || Date.now(),
      ...(cleanPlayerKey(entry.playerKey) ? { playerKey: cleanPlayerKey(entry.playerKey) } : {}),
      ...(Array.isArray(entry.picks) ? { picks: normalizePicks(entry.picks) } : {}),
    }))
    .filter((entry) => Number.isFinite(entry.score) && entry.score > 0 && entry.score <= 100000);
}

function rank(board: Entry[]): Entry[] {
  return [...board].sort((a, b) => b.score - a.score || a.at - b.at);
}

function cleanName(value: unknown): string {
  return String(value ?? "").trim().slice(0, 24) || "Anon";
}

function cleanPlayerKey(value: unknown): string {
  return String(value ?? "")
    .trim()
    .slice(0, 96);
}

function normalizePicks(raw: unknown): LastManPick[] {
  // Bound the array: picks are deduped to one-per-day (a season is ~366 days),
  // so anything larger is abuse. Without this an anonymous POST could send
  // millions of entries (CPU DoS), and a top-50 entry's oversized picks would be
  // re-normalized on every subsequent board GET (persisted amplification).
  if (!Array.isArray(raw) || raw.length > 400) return [];
  const seen = new Set<string>();
  const picks: LastManPick[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const day = String(row.day ?? "").slice(0, 10);
    const fixtureId = String(row.fixtureId ?? "").slice(0, 64);
    const teamId = String(row.teamId ?? "").toUpperCase().slice(0, 12);
    if (!day || !fixtureId || !teamId || seen.has(day)) continue;
    seen.add(day);
    picks.push({ day, fixtureId, teamId, at: Number(row.at) || Date.now() });
  }
  return picks.sort((a, b) => a.day.localeCompare(b.day));
}

function normalizeLiveScores(raw: unknown): LiveScore[] {
  // A round has a handful of matches; cap to bound per-request work.
  if (!Array.isArray(raw) || raw.length > 1000) return [];
  return raw
    .filter((score): score is Record<string, unknown> => Boolean(score) && typeof score === "object")
    .map((score) => {
      const status: LiveScore["status"] =
        score.status === "ft" || score.status === "live" ? score.status : "upcoming";
      return {
        matchId: String(score.matchId ?? "").slice(0, 64),
        home: String(score.home ?? "").toUpperCase().slice(0, 12),
        away: String(score.away ?? "").toUpperCase().slice(0, 12),
        homeGoals: Math.max(0, Math.floor(Number(score.homeGoals) || 0)),
        awayGoals: Math.max(0, Math.floor(Number(score.awayGoals) || 0)),
        status,
      };
    })
    .filter((score) => score.matchId && score.home && score.away);
}

function recomputeLastManEntry(entry: Entry, liveScores: LiveScore[]): Entry | null {
  const picks = normalizePicks(entry.picks);
  if (picks.length === 0) return null;

  const liveByMatch = new Map(liveScores.map((score) => [score.matchId, score]));
  let survived = 0;
  for (const pick of picks) {
    const live = liveByMatch.get(pick.fixtureId);
    if (!live || live.status !== "ft") {
      return { ...entry, picks, score: survived + 1 };
    }
    const winner = winnerFor(live);
    if (winner !== pick.teamId) return null;
    survived += 1;
  }
  return { ...entry, picks, score: survived };
}

function winnerFor(score: LiveScore): string | null {
  if (score.homeGoals === score.awayGoals) return null;
  return score.homeGoals > score.awayGoals ? score.home : score.away;
}
