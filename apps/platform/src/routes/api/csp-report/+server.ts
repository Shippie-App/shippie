import type { RequestHandler } from './$types';
import { clientIp, hashIp } from '$server/drops/service';

/**
 * CSP violation sink. The hardened Drop CSPs (sealed + shareable) point their
 * `report-uri` here. A violation means either a buggy artefact or — more
 * importantly — an attempted bypass of the Drop sandbox (e.g. an exfiltration
 * fetch hitting `connect-src`). We log a compact, PII-light summary to Workers
 * tail AND persist a METADATA-ONLY row so the Admin → Safety view can surface
 * spikes. We never fail the report and never store request body content.
 *
 * Always responds 204 and is lenient about body shape: browsers post either
 * `application/csp-report` ({ "csp-report": {...} }) or the newer
 * `application/reports+json` (an array of reports).
 *
 * Anti-bloat: a malicious drop could fire thousands of violations to balloon
 * the table, so we rate-limit per hashed reporter IP (RL_MAX_PER_MIN) before
 * inserting. The 204 + tail log still happen past the limit; only the INSERT
 * is skipped.
 */

const FIELD_MAX = 512;
const RL_MAX_PER_MIN = 20;
const DROP_ID_RE = /drp-[a-f0-9]{12}/;

export const POST: RequestHandler = async ({ request, platform }) => {
  let reports: CspViolation[] = [];
  try {
    const raw = await request.text();
    if (raw && raw.length <= 16_384) {
      reports = normalizeReports(JSON.parse(raw) as unknown);
    }
  } catch {
    // Malformed or oversized report — ignore, still 204.
  }

  for (const report of reports) {
    // Keep only the fields useful for abuse triage; drop free-form noise.
    console.warn(
      '[csp-report]',
      JSON.stringify({
        blocked: report.blockedUri,
        directive: report.violatedDirective,
        doc: report.documentUri,
      }),
    );
  }

  const db = platform?.env.DB;
  if (db && reports.length > 0) {
    try {
      const ipHash = await hashIp(clientIp(request));
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const recent = await db
        .prepare(`SELECT COUNT(*) AS c FROM csp_reports WHERE reporter_ip_hash = ? AND created_at >= ?`)
        .bind(ipHash, minuteAgo)
        .first<{ c: number }>();
      let budget = RL_MAX_PER_MIN - Number(recent?.c ?? 0);
      for (const report of reports) {
        if (budget <= 0) break;
        budget -= 1;
        const dropId = report.documentUri ? (DROP_ID_RE.exec(report.documentUri)?.[0] ?? null) : null;
        await db
          .prepare(
            `INSERT INTO csp_reports (id, document_uri, blocked_uri, violated_directive, drop_id, reporter_ip_hash)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            crypto.randomUUID(),
            cap(report.documentUri),
            cap(report.blockedUri),
            cap(report.violatedDirective),
            dropId,
            ipHash,
          )
          .run();
      }
    } catch (err) {
      // Persistence is best-effort; a failure must never break the report.
      console.warn('[csp-report] persist failed', err instanceof Error ? err.message : String(err));
    }
  }

  return new Response(null, { status: 204 });
};

function cap(value: string | undefined): string | null {
  return typeof value === 'string' ? value.slice(0, FIELD_MAX) : null;
}

interface CspViolation {
  blockedUri?: string;
  violatedDirective?: string;
  documentUri?: string;
}

function normalizeReports(parsed: unknown): CspViolation[] {
  if (!parsed || typeof parsed !== 'object') return [];
  // Legacy: { "csp-report": { "blocked-uri": ..., "violated-directive": ..., "document-uri": ... } }
  const legacy = (parsed as Record<string, unknown>)['csp-report'];
  if (legacy && typeof legacy === 'object') return [mapLegacy(legacy as Record<string, unknown>)];
  // Reporting API: [{ "type": "csp-violation", "body": { "blockedURL": ..., "effectiveDirective": ..., "documentURL": ... } }]
  if (Array.isArray(parsed)) {
    return parsed
      .map((entry) => (entry && typeof entry === 'object' ? (entry as Record<string, unknown>).body : null))
      .filter((body): body is Record<string, unknown> => Boolean(body) && typeof body === 'object')
      .map(mapModern);
  }
  return [];
}

function mapLegacy(r: Record<string, unknown>): CspViolation {
  return {
    blockedUri: str(r['blocked-uri']),
    violatedDirective: str(r['violated-directive']),
    documentUri: str(r['document-uri']),
  };
}

function mapModern(b: Record<string, unknown>): CspViolation {
  return {
    blockedUri: str(b.blockedURL),
    violatedDirective: str(b.effectiveDirective ?? b.violatedDirective),
    documentUri: str(b.documentURL),
  };
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value.slice(0, FIELD_MAX) : undefined;
}
