/**
 * POST /api/v1/deploy/callback
 *
 * Receiver for the shippie-build.yml workflow. The GH Actions runner
 * POSTs here when the build either succeeds (R2 upload done) or fails.
 *
 * HMAC verification:
 *   X-Shippie-Signature: sha256=<hex(hmac_sha256(WORKER_PLATFORM_SECRET, raw_body))>
 *
 * Body shapes:
 *   success: { deploy_id, slug, status: 'success', commit_sha, version, files_count, total_bytes }
 *   failure: { deploy_id, slug, status: 'failed', error }
 *
 * On success we mark the deploy row. We only flip apps.active_deploy_id
 * when this deploy is still the app's latest requested deploy; stale async
 * callbacks must never roll back a newer app update.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { getDrizzleClient, schema } from '$server/db/client';
import { verifySha256Signature } from '$server/internal/hmac';
import { finalizeGithubDeploy } from '$server/deploy/finalize';

interface SuccessBody {
  deploy_id: string;
  slug: string;
  status: 'success';
  commit_sha?: string;
  version: number;
  files_count: number;
  total_bytes: number;
  r2_prefix?: string;
  root_path?: string;
}

interface FailureBody {
  deploy_id: string;
  slug: string;
  status: 'failed';
  error?: string;
}

type CallbackBody = SuccessBody | FailureBody;

export const POST: RequestHandler = async (event) => {
  const env = event.platform?.env;
  if (!env?.DB || !env?.CACHE) throw error(500, 'platform bindings unavailable');

  const secret = (env as { WORKER_PLATFORM_SECRET?: string }).WORKER_PLATFORM_SECRET;
  if (!secret) {
    return json({ error: 'callback_secret_not_configured' }, { status: 503 });
  }

  const rawBody = await event.request.text();
  const sig = event.request.headers.get('x-shippie-signature');
  const valid = await verifySha256Signature(secret, rawBody, sig);
  if (!valid) {
    return json({ error: 'invalid_signature' }, { status: 401 });
  }

  let body: CallbackBody;
  try {
    body = JSON.parse(rawBody) as CallbackBody;
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 });
  }

  if (typeof body.deploy_id !== 'string' || typeof body.slug !== 'string') {
    return json({ error: 'invalid_body' }, { status: 400 });
  }

  const db = getDrizzleClient(env.DB);
  const deployRow = await db.query.deploys.findFirst({
    where: eq(schema.deploys.id, body.deploy_id),
  });
  if (!deployRow) {
    return json({ error: 'unknown_deploy' }, { status: 404 });
  }

  const app = await db.query.apps.findFirst({ where: eq(schema.apps.id, deployRow.appId) });
  if (!app) {
    return json({ error: 'orphan_deploy' }, { status: 500 });
  }

  // Security: assert that the slug in the callback body matches the slug
  // stored in the DB for this deploy's app. body.slug comes from an external
  // caller (GH Actions) and must not be trusted for R2 prefix or KV key
  // derivation — use app.slug (the authoritative DB value) for all writes.
  if (body.slug !== app.slug) {
    console.warn(
      `[deploy:callback] slug_mismatch deploy_id=${body.deploy_id} body=${body.slug} db=${app.slug}`,
    );
    return json({ error: 'slug_mismatch' }, { status: 400 });
  }

  const completedAt = new Date().toISOString();

  if (body.status === 'failed') {
    await db
      .update(schema.deploys)
      .set({
        status: 'failed',
        completedAt,
        errorMessage: typeof body.error === 'string' ? body.error.slice(0, 1000) : 'unknown',
      })
      .where(eq(schema.deploys.id, body.deploy_id));
    if (!app.latestDeployId || app.latestDeployId === deployRow.id) {
      await db
        .update(schema.apps)
        .set({
          latestDeployId: deployRow.id,
          latestDeployStatus: 'failed',
          updatedAt: completedAt,
        })
        .where(eq(schema.apps.id, app.id));
    }
    console.log(`[deploy:callback] failure deploy_id=${body.deploy_id} slug=${body.slug}`);
    return json({ ok: true, status: 'failed' });
  }

  // SUCCESS path.
  if (typeof body.version !== 'number' || typeof body.files_count !== 'number' || typeof body.total_bytes !== 'number') {
    return json({ error: 'invalid_success_body' }, { status: 400 });
  }
  if (body.version !== deployRow.version) {
    console.warn(
      `[deploy:callback] version_mismatch deploy_id=${body.deploy_id} body=${body.version} db=${deployRow.version}`,
    );
    return json({ error: 'version_mismatch' }, { status: 400 });
  }

  const authoritativeSlug = app.slug;
  const hasReportedEvidence =
    typeof body.r2_prefix === 'string' && typeof body.root_path === 'string';
  if (!hasReportedEvidence) {
    console.warn(
      `[deploy:callback] legacy_build_evidence deploy_id=${body.deploy_id} slug=${authoritativeSlug}`,
    );
  }

  const finalized = await finalizeGithubDeploy({
    db,
    kv: env.CACHE,
    app,
    deploy: deployRow,
    completedAt,
    evidence: {
      filesCount: body.files_count,
      totalBytes: body.total_bytes,
      r2Prefix: body.r2_prefix ?? `apps/${authoritativeSlug}/v${body.version}`,
      rootPath: body.root_path ?? 'index.html',
      commitSha: body.commit_sha ?? null,
      evidenceMode: hasReportedEvidence ? 'reported' : 'legacy-inferred',
    },
  });

  if (!finalized.ok) {
    console.warn(
      `[deploy:callback] invalid_build_evidence deploy_id=${body.deploy_id} slug=${authoritativeSlug} reason=${finalized.reason}`,
    );
    return json({ error: finalized.error, reason: finalized.reason }, { status: 400 });
  }

  if (!finalized.promoted) {
    console.log(
      `[deploy:callback] stale_success deploy_id=${body.deploy_id} slug=${authoritativeSlug} latest=${app.latestDeployId}`,
    );
    return json({ ok: true, status: 'success', promoted: false, stale: true });
  }

  console.log(
    `[deploy:callback] success deploy_id=${body.deploy_id} slug=${authoritativeSlug} files=${body.files_count} bytes=${body.total_bytes}`,
  );

  return json({ ok: true, status: 'success' });
};
