import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clientIp, hashIp, normalizeDropId } from '$server/drops/service';
import { checkDurableRateLimit, rateLimitedResponse } from '$server/auth/rate-limit';

const REASONS = new Set(['phishing', 'malware', 'illegal', 'spam', 'other']);
const DETAIL_MAX = 2000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX = 5;

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB) throw error(500, 'platform bindings unavailable');

  const id = normalizeDropId(event.params.id);
  if (!id) return json({ error: 'drop_not_found' }, { status: 404 });

  const parsed = await parseReportBody(event.request);
  if ('error' in parsed) return json({ error: parsed.error }, { status: 400 });

  const ipHash = await hashIp(clientIp(event.request));

  // Rate-limit BEFORE the existence check (durable counter, so probes against
  // non-existent ids still count) — otherwise an attacker could enumerate ids
  // for free. RATE_MAX reports per ip per hour.
  const rl = await checkDurableRateLimit({
    db: env.DB,
    key: `drop-report:${ipHash}`,
    limit: RATE_MAX,
    windowMs: RATE_WINDOW_MS,
  });
  if (!rl.ok) return rateLimitedResponse(rl);

  // Accept the report regardless of whether the drop exists — the response must
  // not distinguish a real id from a well-formed-but-absent one (no existence
  // oracle). We only persist a row for a drop that actually exists.
  const drop = await env.DB.prepare('SELECT id FROM drops WHERE id = ? LIMIT 1')
    .bind(id)
    .first<{ id: string }>();
  if (drop) {
    const reportId = `drp-report-${crypto.randomUUID()}`;
    await env.DB.prepare(
      `INSERT INTO drop_reports (id, drop_id, reason, detail, reporter_ip_hash, status)
       VALUES (?, ?, ?, ?, ?, 'open')`,
    )
      .bind(reportId, id, parsed.reason, parsed.detail, ipHash)
      .run();
  }

  return json({ success: true }, { status: 201 });
};

async function parseReportBody(
  request: Request,
): Promise<{ reason: string; detail: string | null } | { error: string }> {
  const contentType = request.headers.get('content-type') ?? '';
  let reasonRaw: unknown;
  let detailRaw: unknown;

  if (contentType.includes('application/json')) {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return { error: 'invalid_json' };
    }
    reasonRaw = body?.reason;
    detailRaw = body?.detail;
  } else {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return { error: 'invalid_form' };
    }
    reasonRaw = form.get('reason');
    detailRaw = form.get('detail');
  }

  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim().toLowerCase() : '';
  if (!reason || !REASONS.has(reason)) return { error: 'invalid_reason' };

  let detail: string | null = null;
  if (typeof detailRaw === 'string') {
    const trimmed = detailRaw.trim();
    if (trimmed.length > 0) detail = trimmed.slice(0, DETAIL_MAX);
  }

  return { reason, detail };
}
