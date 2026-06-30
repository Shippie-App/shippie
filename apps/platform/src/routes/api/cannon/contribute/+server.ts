/**
 * GET  /api/cannon/contribute?kind=&subject=&anonKey= -> { contributions }
 * POST /api/cannon/contribute {kind, subjectId, anonKey, body} -> { ok, status:'pending' }
 *
 * The shared fan-contributions backbone for The Cannon. One store
 * (cannon_contributions) behind three paths: verified match reports
 * ('match-report'), Vault corrections ('vault-edit'), and explain-it glossary
 * entries ('glossary').
 *
 * Honesty + abuse safety by construction:
 *  - A POST always stores the row PENDING. Nothing a fan submits is shown
 *    publicly until a human verifies it.
 *  - GET returns ONLY status='verified' rows for the subject (the public view).
 *    When an anonKey is supplied, it additionally returns that caller's OWN
 *    pending/verified rows for the subject — so a submitter sees their own
 *    "under review" — but never any other user's pending content.
 */
import { json } from '@sveltejs/kit';
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestHandler } from './$types';
import {
  MAX_CONTRIBUTION_BODY,
  MAX_SUBJECT_ID,
  cannonRateLimited as cannonRateLimitedSync,
  cannonRateLimitedDurable,
  cors,
  isValidAnonKey,
  isValidContributionKind,
} from '$lib/server/cannon';

export const OPTIONS: RequestHandler = async () => new Response(null, { headers: cors });

interface ContribRow {
  id: string;
  kind: string;
  subject_id: string;
  body: string;
  status: string;
  created_at: string;
}

/** Public shape — never includes anon_key (no author leak). */
function publicContribution(row: ContribRow & { mine?: boolean }) {
  return {
    id: row.id,
    kind: row.kind,
    subjectId: row.subject_id,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    ...(row.mine !== undefined ? { mine: row.mine } : {}),
  };
}

const COLS = 'id, kind, subject_id, body, status, created_at';

export const GET: RequestHandler = async ({ url, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ contributions: [] }, { headers: cors });

  const kind = url.searchParams.get('kind');
  const subject = url.searchParams.get('subject');
  const anonKey = url.searchParams.get('anonKey');

  if (!isValidContributionKind(kind)) {
    return json({ error: 'invalid-kind' }, { status: 400, headers: cors });
  }
  if (typeof subject !== 'string' || subject.length === 0 || subject.length > MAX_SUBJECT_ID) {
    return json({ error: 'invalid-subject' }, { status: 400, headers: cors });
  }

  // The public view: only verified rows for this subject.
  const verified = ((
    await db
      .prepare(
        `SELECT ${COLS} FROM cannon_contributions WHERE kind = ?1 AND subject_id = ?2 AND status = 'verified' ORDER BY created_at DESC`,
      )
      .bind(kind, subject)
      .all()
  ).results ?? []) as unknown as ContribRow[];

  const out = verified.map((r) => publicContribution({ ...r }));

  // The submitter's own rows for this subject (pending or verified), so they
  // can see their "under review" — but only their own. Never another user's
  // pending content. De-dupe verified rows already in the public list.
  if (isValidAnonKey(anonKey)) {
    const verifiedIds = new Set(verified.map((r) => r.id));
    const mine = ((
      await db
        .prepare(
          `SELECT ${COLS} FROM cannon_contributions WHERE kind = ?1 AND subject_id = ?2 AND anon_key = ?3 ORDER BY created_at DESC`,
        )
        .bind(kind, subject, anonKey)
        .all()
    ).results ?? []) as unknown as ContribRow[];
    for (const r of mine) {
      if (!verifiedIds.has(r.id)) out.push(publicContribution({ ...r, mine: true }));
    }
  }

  return json({ contributions: out }, { headers: cors });
};

export const POST: RequestHandler = async ({ request, platform }) => {
  const db = platform?.env?.DB as D1Database | undefined;
  if (!db) return json({ error: 'unavailable' }, { status: 503, headers: cors });

  // Durable cross-isolate rate limit for the contribute write path.
  // When CACHE is unavailable (local dev / unit tests) falls back to the
  // cheap in-memory limiter so existing IP-gate behaviour is preserved.
  const kv = platform?.env?.CACHE;
  const limited = kv
    ? await cannonRateLimitedDurable(request, 'contribute', kv)
    : cannonRateLimitedSync(request, 'contribute');
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid-json' }, { status: 400, headers: cors });
  }

  const { kind, subjectId, anonKey } = body;
  const text = body.body;

  if (!isValidContributionKind(kind)) {
    return json({ error: 'invalid-kind' }, { status: 400, headers: cors });
  }
  if (!isValidAnonKey(anonKey)) {
    return json({ error: 'invalid-anon-key' }, { status: 400, headers: cors });
  }
  if (typeof subjectId !== 'string' || subjectId.length === 0 || subjectId.length > MAX_SUBJECT_ID) {
    return json({ error: 'invalid-subject' }, { status: 400, headers: cors });
  }
  if (typeof text !== 'string' || text.trim().length === 0) {
    return json({ error: 'empty-body' }, { status: 400, headers: cors });
  }
  const trimmed = text.trim();
  if (trimmed.length > MAX_CONTRIBUTION_BODY) {
    return json({ error: 'body-too-long', max: MAX_CONTRIBUTION_BODY }, { status: 400, headers: cors });
  }

  const id = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO cannon_contributions (id, kind, subject_id, anon_key, body, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)",
    )
    .bind(id, kind, subjectId, anonKey, trimmed, new Date().toISOString())
    .run();

  // Never echo other users' content; the submit confirms only its own status.
  return json({ ok: true, status: 'pending' }, { headers: cors });
};
