/**
 * The Cannon — contribution auto-verification (W2).
 *
 * Reuses the SAME news gateway faithfulness check that gates the news pipeline,
 * applied to pending fan contributions. The honesty contract carries over
 * exactly: this ONLY ever PROMOTES safe content (pending → verified). It never
 * auto-rejects — rejection stays human-only — and anything uncertain stays
 * pending (fail-closed). A human override path (admin verify/reject) is
 * untouched: this just clears the easy, clearly-safe cases automatically.
 *
 * Per kind:
 *   - glossary / vault-edit: claims-of-fact. Run the gateway faithfulness check;
 *     promote to 'verified' ONLY if it passes (faithful + confidence high).
 *     Otherwise leave pending for a human.
 *   - match-report: subjective colour. Auto-publish (verify) only when it is
 *     STRUCTURALLY VALID + NON-ABUSIVE; any concrete claim-of-fact is routed
 *     through the gateway, and a non-faithful verdict leaves it pending.
 *
 * Pure-ish: D1 + the gateway are injected, so the unit test mocks both.
 */
import type { D1Database } from '@cloudflare/workers-types';
import type { NewsGateway } from '$lib/server/cannon/news/types';
import { containsBlockedTerm } from '$lib/server/cannon';

export interface PendingContribution {
  id: string;
  kind: string;
  subject_id: string;
  body: string;
  created_at: string;
}

/** Confidence the gateway must clear to auto-promote a factual contribution. */
export const AUTO_VERIFY_MIN_CONFIDENCE = 0.7;
/** Minimum body length for a match-report to be structurally publishable. */
export const MIN_REPORT_LENGTH = 12;
/** Cap on contributions processed per run, so the AI spend stays bounded. */
export const DEFAULT_CONTRIB_PER_RUN = 20;

/**
 * Does this body assert a concrete claim-of-fact (number, date, scoreline,
 * named transfer/signing)? A purely subjective match-report ("brilliant
 * atmosphere, Saka was unplayable") has none and can publish on structure
 * alone; a factual assertion ("signed for £60m on a 5-year deal") must pass the
 * gateway. Deliberately conservative — when unsure, treat as a claim → verify.
 */
export function assertsFact(body: string): boolean {
  return (
    /\b\d/.test(body) || // any digit (scores, fees, dates, minutes, years)
    /\b(sign(?:s|ed|ing)?|transfer|deal|contract|join(?:s|ed|ing)?|confirm(?:s|ed)?|announce(?:s|d)?|agree(?:s|d)?)\b/i.test(
      body,
    )
  );
}

/**
 * Decide a verdict for ONE pending contribution. Returns 'verified' to promote,
 * or 'pending' to leave it for a human. Never returns 'rejected'.
 */
export async function autoVerifyOne(
  c: PendingContribution,
  gateway: NewsGateway,
): Promise<'verified' | 'pending'> {
  const body = (c.body ?? '').trim();
  if (!body) return 'pending';
  // Abuse is never auto-promoted (and never auto-rejected here — a human sees it).
  if (containsBlockedTerm(body)) return 'pending';

  if (c.kind === 'match-report') {
    // Subjective colour: structural floor first.
    if (body.length < MIN_REPORT_LENGTH) return 'pending';
    // If it makes no concrete claim, it's safe to publish on structure alone.
    if (!assertsFact(body)) return 'verified';
    // Otherwise treat the claim as something to fact-check via the gateway.
  } else if (c.kind !== 'glossary' && c.kind !== 'vault-edit') {
    // Unknown kind → never auto-promote.
    return 'pending';
  }

  // Factual path (glossary / vault-edit / match-report-with-claims): the body is
  // both the summary AND the sole source — the gateway checks it is internally
  // faithful (asserts nothing it doesn't itself support / isn't a fabrication).
  let verdict: { faithful: boolean; confidence: number; corroboratingSources: string[] };
  try {
    verdict = await gateway.verify(
      { title: c.subject_id, body },
      [
        {
          id: c.id,
          sourceName: 'contribution',
          title: c.subject_id,
          text: body,
          publishedAt: c.created_at,
        },
      ],
    );
  } catch {
    // Fail-closed: any gateway error leaves it pending.
    return 'pending';
  }

  const ok = verdict.faithful === true && (verdict.confidence ?? 0) >= AUTO_VERIFY_MIN_CONFIDENCE;
  return ok ? 'verified' : 'pending';
}

/**
 * The cron step: read pending contributions, auto-verify each, and promote the
 * ones that pass. Returns counts for observability. Leaves everything it isn't
 * sure about pending (fail-closed). Bounded per run.
 */
export async function autoVerifyContributions(
  db: D1Database,
  gateway: NewsGateway | null,
  opts: { perRun?: number; log?: (msg: string) => void } = {},
): Promise<{ scanned: number; promoted: number }> {
  // No gateway (manual mode) → no auto-verify; humans clear the queue.
  if (!gateway) return { scanned: 0, promoted: 0 };
  const perRun = opts.perRun ?? DEFAULT_CONTRIB_PER_RUN;
  const log = opts.log ?? ((m: string) => console.warn(m));

  const rows = ((
    await db
      .prepare(
        "SELECT id, kind, subject_id, body, created_at FROM cannon_contributions WHERE status = 'pending' ORDER BY created_at ASC LIMIT ?1",
      )
      .bind(perRun)
      .all()
  ).results ?? []) as unknown as PendingContribution[];

  let promoted = 0;
  for (const c of rows) {
    const verdict = await autoVerifyOne(c, gateway);
    if (verdict === 'verified') {
      await db
        .prepare("UPDATE cannon_contributions SET status = 'verified' WHERE id = ?1 AND status = 'pending'")
        .bind(c.id)
        .run();
      promoted++;
    }
  }

  if (rows.length > 0) {
    log(`[cannon-contrib] auto-verify scanned ${rows.length}, promoted ${promoted}, left ${rows.length - promoted} pending`);
  }
  return { scanned: rows.length, promoted };
}
