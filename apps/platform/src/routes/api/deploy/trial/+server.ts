/**
 * POST /api/deploy/trial
 *
 * Anonymous trial deploys. Generates a slug, stands up trial-{rand}
 * for 24 hours. No auth required — IP-rate-limited via DB lookback.
 *
 * Contract preserved from apps/web/app/api/deploy/trial/route.ts.
 */
import { json, error } from '@sveltejs/kit';
import { eq, and, gte, count } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { getDrizzleClient, schema } from '$server/db/client';
import { deployStatic } from '$server/deploy/pipeline';
import { loadReservedSlugs } from '$server/deploy/reserved-slugs';
import { TRIAL_MAKER_ID, ensureTrialMakerSeeded } from '$server/deploy/trial-maker';
import { createTrialClaimReceipt } from '$server/deploy/trial-claim';
import { remixEligibilityForSlug } from '$server/remix/eligibility';
import { sha256Hex } from '$server/crypto/sha256';

const TRIAL_MAX_ZIP_BYTES = 50 * 1024 * 1024; // 50MB
const TRIAL_PER_IP_LIMIT = 3;
const TRIAL_TTL_MS = 24 * 60 * 60 * 1000;

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB || !env?.APPS || !env?.CACHE) throw error(500, 'platform bindings unavailable');

  const ip = getClientIp(event.request);
  const ipHash = await hashIp(ip);

  // DB rate-limit: count trial apps deployed by this ipHash in last hour.
  const db = getDrizzleClient(env.DB);
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentCount = await db
    .select({ c: count() })
    .from(schema.apps)
    .where(
      and(
        eq(schema.apps.trialIpHash, ipHash),
        gte(schema.apps.createdAt, oneHourAgo),
      ),
    );
  if ((recentCount[0]?.c ?? 0) >= TRIAL_PER_IP_LIMIT) {
    return json(
      { error: 'rate_limited', reason: 'too_many_trial_deploys_this_hour' },
      { status: 429 },
    );
  }

  let form: FormData;
  try {
    form = await event.request.formData();
  } catch {
    return json({ error: 'invalid_form' }, { status: 400 });
  }

  const zip = form.get('zip');
  const remixFrom = String(form.get('remix_from') ?? '').trim();
  if (!(zip instanceof File)) {
    return json({ error: 'missing_zip' }, { status: 400 });
  }
  if (remixFrom && remixFrom === String(form.get('slug') ?? '').trim()) {
    return json(
      { error: 'self_remix_not_allowed', reason: 'An app cannot be deployed as a remix of itself.' },
      { status: 400 },
    );
  }
  if (zip.size > TRIAL_MAX_ZIP_BYTES) {
    return json(
      { error: 'zip_too_large', limit_bytes: TRIAL_MAX_ZIP_BYTES },
      { status: 413 },
    );
  }

  const arrayBuffer = await zip.arrayBuffer();
  const zipBuffer = new Uint8Array(arrayBuffer);
  const zipSha256 = await sha256Hex(zipBuffer);

  const slug = generateTrialSlug();
  const reservedSlugs = await loadReservedSlugs(env.DB);
  const remix = remixFrom ? await remixEligibilityForSlug(db, remixFrom) : null;
  if (remix?.ok === false) {
    return json({ error: 'remix_unavailable', reason: remix.reason }, { status: 400 });
  }
  const remixApp = remix?.ok ? remix.app : null;

  // Self-heal the synthetic trial-maker user row so the apps.maker_id FK
  // is satisfied even on D1 instances where 0005_trial_maker_seed hasn't
  // yet been applied. Idempotent (INSERT OR IGNORE).
  try {
    await ensureTrialMakerSeeded(env.DB);
  } catch (err) {
    console.error('[shippie:deploy:trial] ensureTrialMakerSeeded failed', err);
    return json(
      { error: 'deploy_failed', message: 'trial_maker_seed_failed' },
      { status: 500 },
    );
  }

  let result: Awaited<ReturnType<typeof deployStatic>>;
  try {
    result = await deployStatic({
      slug,
      makerId: TRIAL_MAKER_ID,
      zipBuffer,
      lineage: remixApp
        ? {
            templateId: remixApp.templateId ?? undefined,
            parentAppId: remixApp.id,
            parentVersion: remixApp.latestVersion,
            license: remixApp.license,
            remixAllowed: false,
          }
        : undefined,
      reservedSlugs,
      visibilityScope: 'unlisted',
      db: env.DB,
      r2: env.APPS,
      kv: env.CACHE,
      publicOrigin: env.PUBLIC_ORIGIN ?? 'https://shippie.app',
    });
  } catch (err) {
    console.error('[shippie:deploy:trial] error', err);
    return json(
      {
        error: 'deploy_failed',
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }

  if (!result.success) {
    return json(
      { error: 'deploy_failed', reason: result.reason, preflight: result.preflight },
      { status: 400 },
    );
  }

  if (!result.deployId) {
    return json({ error: 'deploy_failed', message: 'missing_deploy_id' }, { status: 500 });
  }

  // Flip trial flags on the freshly-inserted row.
  if (result.appId) {
    const trialUntil = new Date(Date.now() + TRIAL_TTL_MS).toISOString();
    await db
      .update(schema.apps)
      .set({
        isTrial: true,
        trialUntil,
        trialIpHash: ipHash,
        visibilityScope: 'unlisted',
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schema.apps.id, result.appId));
  }

  const expiresAt = new Date(Date.now() + TRIAL_TTL_MS).toISOString();
  const claimReceipt =
    env.AUTH_SECRET && result.appId
      ? await createTrialClaimReceipt(
          {
            slug,
            appId: result.appId,
            deployId: result.deployId,
            zipSha256,
            expiresAt,
          },
          env.AUTH_SECRET,
        )
      : null;
  const claimTarget = new URLSearchParams({ claim_trial: slug });
  if (claimReceipt) claimTarget.set('claim_receipt', claimReceipt);

  return json({
    success: true,
    slug,
    deploy_id: result.deployId,
    live_url: result.liveUrl,
    report_url: `/maker/apps/${encodeURIComponent(slug)}/deploys/${encodeURIComponent(result.deployId)}`,
    report_json_url: `/api/deploy/${encodeURIComponent(result.deployId)}/report`,
    expires_at: expiresAt,
    files: result.files,
    total_bytes: result.totalBytes,
    claim_url: `/auth/login?return_to=${encodeURIComponent(`/maker?${claimTarget}`)}`,
  });
};

function getClientIp(req: Request): string {
  const real = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip');
  if (real) return real.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return '0.0.0.0';
}

async function hashIp(ip: string): Promise<string> {
  return sha256Hex(ip);
}

function generateTrialSlug(): string {
  // 16 random bytes = 128-bit unguessable slug. Trial links are unlisted and
  // act as the only secret guarding a private app, so the slug must be a real
  // secret (not the old 32-bit value) before public CTAs point at them.
  // `trial-` + 32 hex = 38 chars, within the 63-char slug limit (SLUG_RE).
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `trial-${hex}`;
}
