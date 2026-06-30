import { eq } from 'drizzle-orm';
import type { KVNamespace } from '@cloudflare/workers-types';
import type { ShippieDb } from '../db/client';
import { schema } from '../db/client';
import { buildCsp } from './csp';
import { writeActivePointer, writeAppMeta, writeCspHeader, type AppMeta } from './kv-write';
import type { ShippieJsonLite } from './manifest';

export const DEPLOY_FINALIZER_VERSION = 'github-callback-v1';
export const SHIPPIE_CORE_RELEASE_ID = '2026-06-27-core-release-spine';

export interface GithubBuildEvidence {
  filesCount: number;
  totalBytes: number;
  r2Prefix: string;
  rootPath: string;
  commitSha?: string | null;
  evidenceMode?: 'reported' | 'legacy-inferred';
}

export interface GithubDeployFinalizerApp {
  id: string;
  slug: string;
  name: string;
  type: string;
  category?: string | null;
  themeColor?: string | null;
  backgroundColor?: string | null;
  visibilityScope?: string | null;
  organizationId?: string | null;
  firstPublishedAt?: string | null;
  latestDeployId?: string | null;
  activeDeployId?: string | null;
}

export interface GithubDeployFinalizerDeploy {
  id: string;
  appId: string;
  version: number;
  createdBy?: string | null;
}

export interface FinalizeGithubDeployInput {
  db: ShippieDb;
  kv: KVNamespace;
  app: GithubDeployFinalizerApp;
  deploy: GithubDeployFinalizerDeploy;
  evidence: GithubBuildEvidence;
  completedAt?: string;
}

export type FinalizeGithubDeployResult =
  | { ok: true; promoted: boolean; stale?: boolean; meta: AppMeta }
  | { ok: false; error: string; reason: string };

export function validateGithubBuildEvidence(input: {
  slug: string;
  version: number;
  evidence: GithubBuildEvidence;
}): { ok: true } | { ok: false; reason: string } {
  const expectedPrefix = `apps/${input.slug}/v${input.version}`;
  if (input.evidence.r2Prefix !== expectedPrefix) {
    return {
      ok: false,
      reason: `r2_prefix_mismatch: expected ${expectedPrefix}`,
    };
  }
  if (!Number.isInteger(input.evidence.filesCount) || input.evidence.filesCount <= 0) {
    return { ok: false, reason: 'files_count_must_be_positive' };
  }
  if (!Number.isFinite(input.evidence.totalBytes) || input.evidence.totalBytes <= 0) {
    return { ok: false, reason: 'total_bytes_must_be_positive' };
  }
  const rootPath = input.evidence.rootPath.trim();
  if (
    !rootPath ||
    rootPath.startsWith('/') ||
    rootPath.includes('..') ||
    !rootPath.toLowerCase().endsWith('.html')
  ) {
    return { ok: false, reason: 'root_path_must_be_relative_html' };
  }
  return { ok: true };
}

export async function finalizeGithubDeploy(
  input: FinalizeGithubDeployInput,
): Promise<FinalizeGithubDeployResult> {
  const evidence = validateGithubBuildEvidence({
    slug: input.app.slug,
    version: input.deploy.version,
    evidence: input.evidence,
  });
  if (!evidence.ok) {
    return {
      ok: false,
      error: 'invalid_build_evidence',
      reason: evidence.reason,
    };
  }

  const completedAt = input.completedAt ?? new Date().toISOString();
  const shouldPromote = !input.app.latestDeployId || input.app.latestDeployId === input.deploy.id;
  const manifest = githubFallbackManifest(input.app);
  const csp = buildCsp(manifest);
  const meta = githubAppMetaSnapshot(input.app, input.deploy.version);

  await input.db.insert(schema.deployArtifacts).values({
    deployId: input.deploy.id,
    r2Prefix: input.evidence.r2Prefix,
    fileCount: input.evidence.filesCount,
    totalBytes: input.evidence.totalBytes,
    manifest: {
      source: 'github_actions',
      commit_sha: input.evidence.commitSha ?? null,
      root_path: input.evidence.rootPath,
      evidence_mode: input.evidence.evidenceMode ?? 'reported',
      finalizer_version: DEPLOY_FINALIZER_VERSION,
    },
  });

  await input.db
    .update(schema.deploys)
    .set({
      status: 'success',
      completedAt,
      commitSha: input.evidence.commitSha ?? null,
      preflightStatus: 'github-uploaded',
      preflightReport: {
        passed: true,
        source: 'github_actions',
        evidence: {
          r2_prefix: input.evidence.r2Prefix,
          root_path: input.evidence.rootPath,
          files_count: input.evidence.filesCount,
          total_bytes: input.evidence.totalBytes,
          mode: input.evidence.evidenceMode ?? 'reported',
        },
        finalizer_version: DEPLOY_FINALIZER_VERSION,
      },
      cspHeader: csp.header,
      metaJson: meta as unknown as Record<string, unknown>,
    })
    .where(eq(schema.deploys.id, input.deploy.id));

  if (!shouldPromote) {
    return { ok: true, promoted: false, stale: true, meta };
  }

  await input.db
    .update(schema.apps)
    .set({
      activeDeployId: input.deploy.id,
      latestDeployId: input.deploy.id,
      latestDeployStatus: 'success',
      lastDeployedAt: completedAt,
      firstPublishedAt: input.app.firstPublishedAt ?? completedAt,
      updatedAt: completedAt,
    })
    .where(eq(schema.apps.id, input.app.id));

  await input.db.insert(schema.auditLog).values({
    organizationId: input.app.organizationId ?? null,
    actorUserId: input.deploy.createdBy ?? null,
    action: 'deployed',
    targetType: 'app',
    targetId: input.app.id,
    metadata: {
      slug: input.app.slug,
      deployId: input.deploy.id,
      version: input.deploy.version,
      sourceType: 'github',
      finalizer_version: DEPLOY_FINALIZER_VERSION,
    },
  });

  await writeAppMeta(input.kv, input.app.slug, meta);
  await writeCspHeader(input.kv, input.app.slug, csp.header);
  await writeActivePointer(input.kv, input.app.slug, input.deploy.version);

  return { ok: true, promoted: true, meta };
}

function githubFallbackManifest(app: GithubDeployFinalizerApp): ShippieJsonLite {
  return {
    slug: app.slug,
    name: app.name,
    type: normalizeAppType(app.type),
    category: app.category ?? 'other',
    theme_color: app.themeColor ?? '#E8603C',
    background_color: app.backgroundColor ?? '#ffffff',
    permissions: {
      auth: false,
      storage: 'none',
      files: false,
      notifications: false,
      analytics: true,
      external_network: false,
    },
  };
}

function githubAppMetaSnapshot(app: GithubDeployFinalizerApp, version: number): AppMeta {
  return {
    slug: app.slug,
    name: app.name,
    tagline: null,
    description: null,
    category: app.category ?? null,
    type: normalizeAppType(app.type),
    theme_color: app.themeColor ?? '#E8603C',
    background_color: app.backgroundColor ?? '#ffffff',
    version,
    visibility_scope: normalizeVisibilityScope(app.visibilityScope),
    organization_id: app.organizationId ?? undefined,
    permissions: {
      auth: false,
      storage: 'none',
      files: false,
      notifications: false,
      analytics: true,
      external_network: false,
    },
    allowed_connect_domains: [],
    routing: {
      mode: 'spa',
    },
    runtime_channel: 'stable',
    shippie_core_release: SHIPPIE_CORE_RELEASE_ID,
    deploy_finalizer_version: DEPLOY_FINALIZER_VERSION,
  };
}

function normalizeAppType(value: string): ShippieJsonLite['type'] {
  return value === 'app' || value === 'website' || value === 'web_app' ? value : 'web_app';
}

function normalizeVisibilityScope(value: string | null | undefined): AppMeta['visibility_scope'] {
  if (value === 'public' || value === 'private' || value === 'team') return value;
  return 'unlisted';
}
