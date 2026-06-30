/**
 * Deploy pipeline orchestrator — Worker-friendly port of
 * apps/web/lib/deploy/index.ts:deployStaticHot.
 *
 * Single hot path (Phase 4b drops the cold-path autopack entirely;
 * ranking + autopack land in Phase 7 or later — they're not on the
 * happy path for "ship a zip and see it live").
 *
 * Steps:
 *   1. Extract zip (with zip-slip protection)
 *   2. Derive manifest (maker metadata + local-data passport defaults)
 *   3. Preflight checks (slug + reserved-paths + SW + size + server-code)
 *   4. Upsert apps + deploys rows (Drizzle on D1)
 *   5. PWA + CSP injection into HTML files
 *   6. Upload files to R2 (native binding)
 *   7. Mark deploy success, flip apps.active_deploy_id, write KV
 *      (`apps:{slug}:meta`, `apps:{slug}:csp`, then `apps:{slug}:active`
 *      flip-last for atomicity from the Worker's read perspective).
 */
import { eq, and, desc, isNotNull } from 'drizzle-orm';
import type { D1Database, R2Bucket, KVNamespace } from '@cloudflare/workers-types';
import {
  analyseApp,
  classifyKind,
  runSecurityScan,
  runPrivacyAudit,
  computeSecurityScore,
  computePrivacyGrade,
  extractRemixSpec,
  localize,
  runLocalToolPolicyScan,
  runConnectionGuardScan,
  type SecurityScanReport,
  type LocalToolPolicyReport,
  type ConnectionGuardReport,
  type LocalizeTransform,
  type RemixSpec,
} from '@shippie/analyse';
import { buildShippiePackage, createShippiePackageArchive } from '@shippie/app-package-builder';
import {
  SHIPPIE_PERMISSIONS_SCHEMA,
  type ContainerEligibility,
  type AppPermissions,
  type PackageDomains,
  type SourceMetadata,
  type TrustReport,
} from '@shippie/app-package-contract';
import { getDrizzleClient, schema } from '../db/client';
import { extractZipSafe } from './zip-extract';
import { resolveStableDataFamily } from './data-family';
import { normalizeDeployOutput } from './output-normalize';
import { deriveManifest, type ShippieJsonLite } from './manifest';
import { runPreflight, type PreflightReport } from './preflight';
import { detectRouteMode, type RouteModeDecision } from './route-mode';
import { recoverAssetReferences } from './asset-recovery';
import { uploadFilesToR2 } from './r2-upload';
import {
  writeAppMeta,
  writeActivePointer,
  writeCspHeader,
  writeAppProfile,
  writeAppKindProfile,
} from './kv-write';
import { buildCsp } from './csp';
import { computeBehaviorDelta, behaviorProfileFromManifest, type BehaviorProfile } from './behavior-delta';
import { profileFromDetection, type AppKind } from '$lib/types/app-kind';
import {
  emptyReport,
  deployReportKey,
  packageArtifactKey,
  packageArtifactPrefix,
  type DeployReport,
  type DeployStep,
} from './deploy-report';
import { runHealthCheck } from './health-check';
import {
  createEventEmitter,
  serializeEventsNdjson,
  deployEventsKey,
  type DeployEventEmitter,
} from './deploy-events';
import { detectStaticBundlePwaReadiness } from './pwa-readiness';
import { resolveSurface } from './surface-resolver';
import { clampArcadeSurface } from './arcade-surface-guard';
import type { Surface } from '$lib/curation/schema';
import { publicAppUrl, runtimeSubdomainUrl } from '$lib/url-policy';
import {
  checkArcadePurity,
  checkArcadeConnectDomains,
} from './arcade-purity-check';
import { checkAppSlugAvailability } from '$server/apps/slug-availability';
import { mediaFromPermissionTokens } from '$lib/container/state';

/** Platform-policy default for the analytics capability when a maker doesn't
 *  declare permissions. Intentionally fail-open (aggregate-only, PII-light). */
const DEFAULT_ANALYTICS_PERMISSION = true;

const IMMERSIVE_BASE_STYLE = `<style data-shippie-immersive-base>
:root{--shippie-safe-top:env(safe-area-inset-top,0px);--shippie-safe-right:env(safe-area-inset-right,0px);--shippie-safe-bottom:env(safe-area-inset-bottom,0px);--shippie-safe-left:env(safe-area-inset-left,0px)}
html{min-height:100%;touch-action:manipulation;-webkit-tap-highlight-color:transparent;overscroll-behavior-y:contain}
body{min-height:100svh;min-height:100dvh;overscroll-behavior-y:contain}
button,a[role="button"],[role="button"],nav,header,[data-shippie-ui],.card,.tile{-webkit-user-select:none;user-select:none;touch-action:manipulation}
input,textarea,select,[contenteditable="true"],article,main,p,li{-webkit-user-select:text;user-select:text}
@media (max-width:640px){input,textarea,select,[contenteditable="true"]{font-size:16px!important}}
</style>`;

const IMMERSIVE_VIEWPORT =
  'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content';

export interface DeployStaticInput {
  slug: string;
  makerId: string;
  zipBuffer: Uint8Array;
  shippieJson?: ShippieJsonLite;
  visibilityScope?: 'public' | 'unlisted' | 'private' | 'team';
  organizationId?: string | null;
  lineage?: DeployLineageOverride;
  /**
   * Explicit surface chosen via the upload form picker. Only set when
   * the maker picked App / Game / Experiment in `/new` (i.e. omitted
   * when they left the default "Auto"). Loses to `manifest.curation
   * .surface`; wins over the existing D1 row's surface. See
   * `surface-resolver.ts` for the full priority chain.
   */
  surfaceOverride?: Surface;
  reservedSlugs: ReadonlySet<string>;
  /** Bindings — pulled from event.platform.env in the route. */
  db: D1Database;
  r2: R2Bucket;
  kv: KVNamespace;
  /** PUBLIC_ORIGIN env var, e.g. "https://shippie.app". Drives live-URL shape. */
  publicOrigin: string;
}

export interface DeployLineageOverride {
  templateId?: string | null;
  parentAppId?: string | null;
  parentVersion?: string | null;
  sourceRepo?: string | null;
  sourceCommit?: string | null;
  license?: string | null;
  remixAllowed?: boolean;
}

export interface DeployStaticResult {
  success: boolean;
  version: number;
  files: number;
  totalBytes: number;
  preflight: PreflightReport;
  liveUrl: string;
  visibilityScope?: 'public' | 'unlisted' | 'private' | 'team';
  reason?: string;
  appId?: string;
  deployId?: string;
  notes?: string[];
}

export async function deployStatic(input: DeployStaticInput): Promise<DeployStaticResult> {
  const startedAt = Date.now();
  const emitter = createEventEmitter(startedAt);

  // 1. Extract
  const extracted = extractZipSafe(input.zipBuffer);
  if (!extracted.ok) {
    emitter.emit({ type: 'deploy_failed', reason: extracted.reason, step: 'extract' });
    return failReport(input.slug, extracted.reason);
  }
  let files = extracted.files;
  let totalBytes = extracted.totalBytes;
  const remixSpec = extractRemixSpec({ files });
  emitter.emit({
    type: 'deploy_received',
    slug: input.slug,
    version: 0, // not yet known; updated below
    files: files.size,
    bytes: totalBytes,
  });

  // 1b. Normalize framework output folders (`dist`, `out`, `build`, ...)
  // to the runtime root. Without this, a normal Vite/Next/Svelte export can
  // pass preflight but fail live because `/` cannot find root index.html.
  const normalized = normalizeDeployOutput(files);
  files = normalized.files;
  totalBytes = normalized.totalBytes;
  if (normalized.indexPath) {
    emitter.emit({
      type: 'framework_detected',
      framework: normalized.framework,
      indexPath: normalized.indexPath,
    });
  }
  const routing = detectRouteMode(files);
  emitter.emit({
    type: 'route_mode_detected',
    mode: routing.mode,
    confidence: routing.confidence,
    reasons: routing.reasons.slice(0, 3),
  });

  // 2. Manifest
  const manifestResult = deriveManifest({
    slug: input.slug,
    shippieJson: input.shippieJson,
    files,
  });
  if (manifestResult.error) {
    return failReport(input.slug, `Invalid shippie.json: ${manifestResult.error}`);
  }
  const manifest = manifestResult.manifest;
  const pwaReadiness = detectStaticBundlePwaReadiness({ files, manifest });

  const assetRecovery = recoverAssetReferences(files);
  files = assetRecovery.files;
  totalBytes = assetRecovery.totalBytes;
  for (const fix of assetRecovery.fixes.slice(0, 50)) {
    emitter.emit({
      type: 'asset_fixed',
      kind: fix.kind,
      before: fix.before,
      after: fix.after,
      file: fix.file,
    });
  }

  // 3. Preflight
  const preflight = runPreflight({
    slug: input.slug,
    manifest: { type: manifest.type, name: manifest.name, data: manifest.data },
    files,
    totalBytes,
    reservedSlugs: input.reservedSlugs,
  });

  if (!preflight.passed) {
    return {
      success: false,
      version: 0,
      files: files.size,
      totalBytes,
      preflight,
      liveUrl: '',
      reason: preflight.blockers.map((b) => b.title).join(' · '),
    };
  }

  const localToolPolicy = runLocalToolPolicyScan(files);
  if (!localToolPolicy.passed) {
    const blockedPreflight = preflightWithLocalToolPolicyBlocks(preflight, localToolPolicy);
    emitter.emit({ type: 'deploy_failed', reason: 'local_tool_policy', step: 'preflight' });
    return {
      success: false,
      version: 0,
      files: files.size,
      totalBytes,
      preflight: blockedPreflight,
      liveUrl: '',
      reason: blockedPreflight.blockers.map((b) => b.title).join(' · '),
    };
  }

  const connectionGuard = runConnectionGuardScan(files, {
    appHost: appHostFromPublicOrigin(input.publicOrigin, input.slug),
    declaredConnectDomains: manifest.allowed_connect_domains ?? [],
    declaredResourceDomains: manifest.allowed_resource_domains ?? [],
  });
  if (!connectionGuard.passed) {
    const blockedPreflight = preflightWithConnectionGuardBlocks(preflight, connectionGuard);
    emitter.emit({ type: 'deploy_failed', reason: 'connection_guard', step: 'preflight' });
    return {
      success: false,
      version: 0,
      files: files.size,
      totalBytes,
      preflight: blockedPreflight,
      liveUrl: '',
      reason: blockedPreflight.blockers.map((b) => b.title).join(' · '),
    };
  }

  // 3b. Arcade purity gate. Run BEFORE we touch D1 / R2 so a dirty
  // upload bounces with no side effects. We need the resolved surface
  // to know whether to enforce — peek the existing apps row up front
  // so the resolver can preserve-on-redeploy correctly. (The full
  // upsert below uses the same resolved value, so this is one D1
  // round-trip we'd otherwise pay later anyway.)
  const _earlyDb = getDrizzleClient(input.db);
  const _existingForGate = await _earlyDb.query.apps.findFirst({
    where: eq(schema.apps.slug, input.slug),
    columns: { id: true, surface: true, makerId: true },
  });
  const _gateSurface = clampArcadeSurface({
    slug: input.slug,
    surface: resolveSurface({
      manifestSurface: manifest.curation?.surface,
      formOverride: input.surfaceOverride,
      existingSurface: _existingForGate?.surface,
    }).surface,
  });
  if (_gateSurface.surface === 'arcade') {
    const purity = checkArcadePurity(files);
    const connectCheck = checkArcadeConnectDomains(manifest.allowed_connect_domains);
    if (!purity.ok || !connectCheck.ok) {
      const lines: string[] = [];
      if (!purity.ok) {
        for (const o of purity.offences.slice(0, 10)) {
          lines.push(`${o.file}${o.line ? `:${o.line}` : ''} — ${o.kind}: ${o.pattern}`);
        }
        if (purity.offences.length > 10) {
          lines.push(`(${purity.offences.length - 10} more)`);
        }
      }
      if (!connectCheck.ok) {
        lines.push(
          `allowed_connect_domains contains non-Shippie hosts: ${connectCheck.offences.join(', ')}`,
        );
      }
      const reason =
        `Arcade purity check failed. Arcade games may not bundle ad/tracker/IAP code or call out to external hosts. ` +
        `Either remove the offending code OR change curation.surface to "labs" (Labs runs the same scanner in report-only mode).\n\n` +
        lines.join('\n');
      emitter.emit({ type: 'deploy_failed', reason: 'arcade_purity', step: 'purity' });
      return failReport(input.slug, reason);
    }
  }

  const securityReport = runSecurityScan(files, null);
  emitSecurityScanEvents(emitter, securityReport, files.size);
  if (securityReport.blocks > 0) {
    const blockedPreflight = preflightWithSecurityBlocks(preflight, securityReport);
    return {
      success: false,
      version: 0,
      files: files.size,
      totalBytes,
      preflight: blockedPreflight,
      liveUrl: '',
      reason: blockedPreflight.blockers.map((b) => b.title).join(' · '),
    };
  }

  const db = getDrizzleClient(input.db);
  const policyAllowedConnectDomains = uniqueStrings([
    ...(manifest.allowed_connect_domains ?? []),
    ...localToolPolicy.referenceDomains,
    ...connectionGuardConnectDomains(connectionGuard),
  ]);

  // 4. Upsert apps row
  let appRow = await db.query.apps.findFirst({
    where: eq(schema.apps.slug, input.slug),
  });
  const slugAvailability = await checkAppSlugAvailability(db, input.slug, {
    excludeAppId: appRow?.makerId === input.makerId ? appRow.id : null,
    reservedSlugs: input.reservedSlugs,
  });
  if (!slugAvailability.available) {
    return failReport(input.slug, unavailableSlugReason(input.slug, slugAvailability.reason));
  }

  // Resolve marketplace surface BEFORE the insert/update so it lands
  // in D1 atomically with the rest of the row. Resolution priority is
  // documented in `surface-resolver.ts`: manifest > form > existing >
  // 'featured'. Crucially, when neither manifest nor form sets a
  // surface, the existing row's value is preserved — a redeploy never
  // silently demotes an arcade game back to featured.
  const _resolved = resolveSurface({
    manifestSurface: manifest.curation?.surface,
    formOverride: input.surfaceOverride,
    existingSurface: appRow?.surface,
  });
  const _clamped = clampArcadeSurface({ slug: input.slug, surface: _resolved.surface });
  const resolvedSurface = { surface: _clamped.surface, source: _resolved.source };
  const arcadeSurfaceDowngraded = _clamped.downgraded;
  const resolvedVisibilityScope = resolveDeployVisibilityScope({
    inputVisibility: input.visibilityScope,
    manifestVisibility: manifest.visibility,
    existingVisibility: appRow?.visibilityScope,
  });
  // When neither the form nor the manifest set visibility, the resolved
  // value is just the row as it stood at pipeline start. Deploys can run
  // for a while (R2 upload, scans) — a visibility toggle landing mid-deploy
  // must not be clobbered by the final writes, so those re-read the row.
  const visibilityWasExplicit =
    input.visibilityScope != null || manifest.visibility != null;

  if (!appRow) {
    const [inserted] = await db
      .insert(schema.apps)
      .values({
        slug: input.slug,
        name: manifest.name,
        tagline: manifest.tagline ?? null,
        description: manifest.description ?? null,
        type: manifest.type,
        category: manifest.category,
        surface: resolvedSurface.surface,
        themeColor: manifest.theme_color ?? '#14120F',
        backgroundColor: manifest.background_color ?? '#ffffff',
        sourceType: 'zip',
        makerId: input.makerId,
        organizationId: input.organizationId ?? null,
        visibilityScope: resolvedVisibilityScope,
        currentPwaReadiness: pwaReadiness.status,
        currentPwaReadinessReasons: pwaReadiness.reasons,
        currentPwaReadinessCheckedAt: pwaReadiness.checkedAt,
      })
      .returning();
    if (!inserted) return failReport(input.slug, 'Failed to create app row');
    appRow = inserted;
  } else if (appRow.makerId !== input.makerId) {
    return failReport(input.slug, `Slug '${input.slug}' is already claimed by another maker.`);
  } else if (
    resolvedSurface.source === 'manifest' ||
    resolvedSurface.source === 'form'
  ) {
    // Maker explicitly changed surface (manifest declared, OR form
    // override). Mutate D1. When `source === 'existing'` we leave the
    // row alone — that's the preserve-on-redeploy path.
    if (appRow.surface !== resolvedSurface.surface) {
      await db
        .update(schema.apps)
        .set({ surface: resolvedSurface.surface })
        .where(eq(schema.apps.id, appRow.id));
      appRow = { ...appRow, surface: resolvedSurface.surface };
    }
  }

  // Enforcement: refuse to publish a new version of a suspended app. The
  // dedicated apps:{slug}:suspended KV key already keeps it offline; this
  // also stops a deploy that began before suspension (or an async github
  // callback landing after) from uploading + flipping a new version live.
  if (isDeployBlockedBySuspension(appRow)) {
    return failReport(input.slug, `'${input.slug}' is suspended by Shippie and cannot accept new deploys.`);
  }

  const [existingLineage] = await db
    .select()
    .from(schema.appLineage)
    .where(eq(schema.appLineage.appId, appRow.id))
    .limit(1);
  const resolvedLineage = resolveLineageValues(
    manifest,
    input.lineage,
    existingLineage ?? null,
    appRow.githubRepo,
  );
  if (isSelfRemixLineage(resolvedLineage.parentAppId, appRow.id)) {
    return failReport(input.slug, 'An app cannot be deployed as a remix of itself.');
  }
  const sourceMetadata = sourceMetadataFromLineage(resolvedLineage);

  // Determine next version
  const latest = await db
    .select({ version: schema.deploys.version })
    .from(schema.deploys)
    .where(eq(schema.deploys.appId, appRow.id))
    .orderBy(desc(schema.deploys.version))
    .limit(1);
  const version = (latest[0]?.version ?? 0) + 1;

  // 5. Insert deploys row in 'building' state
  const [deployRow] = await db
    .insert(schema.deploys)
    .values({
      appId: appRow.id,
      version,
      sourceType: 'zip',
      status: 'building',
      shippieJson: manifest as unknown as Record<string, unknown>,
      createdBy: input.makerId,
    })
    .returning();
  if (!deployRow) return failReport(input.slug, 'Failed to create deploy row');

  // 6. CSP + PWA injection
  const csp = buildCsp(manifest, {
    connectDomains: policyAllowedConnectDomains,
    policy: connectionGuard.csp,
  });
  injectIntoHtmlFiles(files, csp.metaTag, manifest, version);
  emitter.emit({
    type: 'essentials_injected',
    injected: [
      'csp',
      'viewport',
      'charset',
      'lang',
      'og_tags',
      'theme_color',
      'favicon',
      'apple_mobile_web_app',
      'mobile_web_app',
    ],
  });

  // 7. Upload to R2
  emitter.emit({ type: 'upload_started', files: files.size, bytes: totalBytes });
  let upload: Awaited<ReturnType<typeof uploadFilesToR2>>;
  try {
    upload = await uploadFilesToR2(input.r2, input.slug, version, files);
  } catch (err) {
    emitter.emit({
      type: 'deploy_failed',
      reason: `r2_upload_failed: ${(err as Error).message}`,
      step: 'upload',
    });
    await flushEvents(input.r2, input.slug, version, emitter);
    await db
      .update(schema.deploys)
      .set({ status: 'failed', completedAt: new Date().toISOString(), errorMessage: (err as Error).message })
      .where(eq(schema.deploys.id, deployRow.id));
    return failReport(input.slug, `r2_upload_failed: ${(err as Error).message}`);
  }
  emitter.emit({ type: 'upload_finished', files: files.size, bytes: upload.totalBytes });

  // 8. Insert deploy_artifacts + mark deploy success + flip active
  await db.insert(schema.deployArtifacts).values({
    deployId: deployRow.id,
    r2Prefix: `apps/${input.slug}/v${version}`,
    fileCount: files.size,
    totalBytes: upload.totalBytes,
    manifest: { files: upload.manifest } as unknown as Record<string, unknown>,
  });

  // Behavior-delta monitoring (informational, never blocks): diff this
  // version's profile against the previous active deploy's stored profile.
  // Surfaced in /admin/updates so a human can glance at popular apps that
  // suddenly add a connect domain / capability (benign-v1 → malicious-v2).
  const nextProfile = behaviorProfileFromManifest(manifest, {
    totalBytes: upload.totalBytes,
    kind: typeof manifest.kind === 'string' ? manifest.kind : null,
  });
  let prevProfile: BehaviorProfile | null = null;
  if (appRow.activeDeployId) {
    const [prevDeploy] = await db
      .select({ behaviorDeltaJson: schema.deploys.behaviorDeltaJson })
      .from(schema.deploys)
      .where(eq(schema.deploys.id, appRow.activeDeployId))
      .limit(1);
    const stored = prevDeploy?.behaviorDeltaJson as { profile?: BehaviorProfile } | null | undefined;
    prevProfile = stored?.profile ?? null;
  }
  const behaviorDelta = computeBehaviorDelta(prevProfile, nextProfile);

  const completedAt = new Date().toISOString();
  await db
    .update(schema.deploys)
    .set({
      status: 'success',
      completedAt,
      durationMs: Date.now() - startedAt,
      preflightStatus: 'passed',
      preflightReport: preflight as unknown as Record<string, unknown>,
      cspHeader: csp.header,
      behaviorDeltaJson: { profile: nextProfile, delta: behaviorDelta } as unknown as Record<string, unknown>,
    })
    .where(eq(schema.deploys.id, deployRow.id));

  let finalVisibilityScope = resolvedVisibilityScope;
  if (!visibilityWasExplicit) {
    const freshRow = await db.query.apps.findFirst({
      where: eq(schema.apps.id, appRow.id),
      columns: { visibilityScope: true },
    });
    if (freshRow) finalVisibilityScope = normalizeVisibilityScope(freshRow.visibilityScope);
  }

  await db
    .update(schema.apps)
    .set({
      activeDeployId: deployRow.id,
      latestDeployId: deployRow.id,
      latestDeployStatus: 'success',
      visibilityScope: finalVisibilityScope,
      organizationId: input.organizationId ?? appRow.organizationId,
      lastDeployedAt: completedAt,
      firstPublishedAt: appRow.firstPublishedAt ?? completedAt,
      currentPwaReadiness: pwaReadiness.status,
      currentPwaReadinessReasons: pwaReadiness.reasons,
      currentPwaReadinessCheckedAt: pwaReadiness.checkedAt,
      updatedAt: completedAt,
    })
    .where(eq(schema.apps.id, appRow.id));

  await db.insert(schema.auditLog).values({
    organizationId: input.organizationId ?? appRow.organizationId ?? null,
    actorUserId: input.makerId,
    action: 'deployed',
    targetType: 'app',
    targetId: appRow.id,
    metadata: {
      slug: input.slug,
      deployId: deployRow.id,
      version,
      visibilityScope: finalVisibilityScope,
      sourceType: 'zip',
    },
  });

  // Upsert app_permissions
  const permValues = {
    auth: manifest.permissions?.auth ?? false,
    storage: manifest.permissions?.storage ?? 'none',
    files: manifest.permissions?.files ?? false,
    notifications: manifest.permissions?.notifications ?? false,
    // Platform policy: aggregate-only, PII-light analytics is ON by default when
    // a maker doesn't declare permissions (deliberately fail-OPEN here, unlike the
    // other capabilities — the platform's anonymous usage insight depends on it).
    // This is the one intentional non-least-privilege default; kept explicit.
    analytics: manifest.permissions?.analytics ?? DEFAULT_ANALYTICS_PERMISSION,
    externalNetwork: manifest.permissions?.external_network ?? false,
    allowedConnectDomains: policyAllowedConnectDomains,
    updatedAt: completedAt,
  };
  await db
    .insert(schema.appPermissions)
    .values({ appId: appRow.id, ...permValues })
    .onConflictDoUpdate({
      target: [schema.appPermissions.appId],
      set: permValues,
    });

  const lineageValues = {
    templateId: resolvedLineage.templateId,
    parentAppId: resolvedLineage.parentAppId,
    parentVersion: resolvedLineage.parentVersion,
    sourceRepo: resolvedLineage.sourceRepo,
    sourceCommit: resolvedLineage.sourceCommit,
    license: resolvedLineage.license,
    remixAllowed: resolvedLineage.remixAllowed,
    updatedAt: completedAt,
  };
  await db
    .insert(schema.appLineage)
    .values({ appId: appRow.id, ...lineageValues })
    .onConflictDoUpdate({
      target: [schema.appLineage.appId],
      set: lineageValues,
    });

  // 9. KV writes — meta + csp first, active LAST so the Worker's read of
  // `active` always finds coherent meta + csp for that version.
  const metaSnapshot = {
    slug: input.slug,
    name: manifest.name,
    tagline: manifest.tagline ?? null,
    description: manifest.description ?? null,
    category: manifest.category ?? null,
    type: manifest.type,
    theme_color: manifest.theme_color ?? '#E8603C',
    background_color: manifest.background_color ?? '#ffffff',
    icon: manifest.presentation?.icon ?? manifest.icon,
    presentation: manifest.presentation,
    version,
    visibility_scope: finalVisibilityScope,
    organization_id: input.organizationId ?? appRow.organizationId ?? undefined,
    permissions: manifest.permissions ?? {
      auth: false,
      storage: 'none',
      files: false,
      notifications: false,
      analytics: DEFAULT_ANALYTICS_PERMISSION, // see platform-policy note above
    },
    data: manifest.data,
    allowed_connect_domains: policyAllowedConnectDomains,
    connection_guard: compactConnectionGuardForMeta(connectionGuard),
    workflow_probes: manifest.workflow_probes ?? [],
    routing: { mode: routing.mode },
    pwa_readiness: {
      status: pwaReadiness.status,
      reasons: pwaReadiness.reasons,
      checked_at: pwaReadiness.checkedAt,
    },
  };
  await writeAppMeta(input.kv, input.slug, metaSnapshot);
  await writeCspHeader(input.kv, input.slug, csp.header);
  // Persist the exact meta blob so a rollback can restore the full security
  // posture of this version (not just the version number).
  await db
    .update(schema.deploys)
    .set({ metaJson: metaSnapshot as unknown as Record<string, unknown> })
    .where(eq(schema.deploys.id, deployRow.id));

  // Deploy-time AppProfile from @shippie/analyse. Stored under
  // `apps:{slug}:profile` for the maker dashboard's Enhancements tab + the
  // PWA manifest's smart defaults. Failure here is non-blocking — the
  // analyse step is purely informational and a corrupt profile shouldn't
  // block a successful deploy.
  try {
    const profile = await analyseApp({ files });
    await writeAppProfile(input.kv, input.slug, profile);
  } catch (err) {
    console.error('[shippie:deploy] analyseApp failed', err);
  }

  // Legacy kind classification. This remains non-blocking and maker-facing
  // only while older rows migrate to the Local App + capabilities model.
  // Public copy should use the Local App policy, not Local/Connected/Cloud.
  let kindProfileForReport: ReturnType<typeof profileFromDetection> | null = null;
  try {
    const detection = classifyKind(files);
    const declared = (input.shippieJson?.kind as AppKind | undefined) ?? undefined;
    const kindProfile = profileFromDetection(detection, declared);
    kindProfileForReport = kindProfile;

    await writeAppKindProfile(input.kv, input.slug, kindProfile);
    await db
      .update(schema.deploys)
      .set({ kindProfileJson: kindProfile as unknown as Record<string, unknown> })
      .where(eq(schema.deploys.id, deployRow.id));
    await db
      .update(schema.apps)
      .set({
        currentDetectedKind: kindProfile.detectedKind,
        currentPublicKindStatus: kindProfile.publicKindStatus,
      })
      .where(eq(schema.apps.id, appRow.id));
    emitter.emit({
      type: 'kind_classified',
      detected: kindProfile.detectedKind,
      declared: kindProfile.declaredKind,
      publicKind: kindProfile.publicKind,
      publicStatus: kindProfile.publicKindStatus,
      confidence: kindProfile.confidence,
      reasons: kindProfile.reasons.slice(0, 5),
    });
  } catch (err) {
    console.error('[shippie:deploy] classifyKind failed', err);
  }

  // Phase 2 Deploy Truth — privacy audit + deploy report artifact, reusing
  // the security scan that already passed the pre-upload blocker gate above.
  // Scores are still maker-facing only; users see kind/proof surfaces until
  // the public trust card matures.
  try {
    await writeDeployReport({
      db,
      r2: input.r2,
      slug: input.slug,
      appId: appRow.id,
      deployId: deployRow.id,
      makerId: input.makerId,
      version,
      files,
      routing,
      kindProfile: kindProfileForReport,
      manifest,
      remixSpec,
      sourceMetadata,
      durationMs: Date.now() - startedAt,
      totalBytes: upload.totalBytes,
      preflight,
      securityReport,
      localToolPolicy,
      connectionGuard,
      emitter,
    });
  } catch (err) {
    console.error('[shippie:deploy] writeDeployReport failed', err);
  }

  await writeActivePointer(input.kv, input.slug, version);

  const liveUrl = resolveLiveUrl(input.publicOrigin, input.slug);
  emitter.emit({
    type: 'deploy_live',
    liveUrl,
    durationMs: Date.now() - startedAt,
  });

  // Flush events to R2 last so the artifact reflects the final state.
  // Non-blocking: a failed flush should never break the deploy itself.
  await flushEvents(input.r2, input.slug, version, emitter);

  if (arcadeSurfaceDowngraded) {
    console.warn('[deploy] arcade surface downgraded for non-baked slug', input.slug);
  }

  return {
    success: true,
    version,
    files: files.size,
    totalBytes: upload.totalBytes,
    preflight,
    liveUrl,
    visibilityScope: finalVisibilityScope,
    appId: appRow.id,
    deployId: deployRow.id,
    notes: manifestResult.notes.length > 0 ? manifestResult.notes : undefined,
  };
}

async function flushEvents(
  r2: R2Bucket,
  slug: string,
  version: number,
  emitter: DeployEventEmitter,
): Promise<void> {
  try {
    const ndjson = serializeEventsNdjson(emitter.events());
    await r2.put(deployEventsKey(slug, version), ndjson, {
      httpMetadata: { contentType: 'application/x-ndjson; charset=utf-8' },
    });
  } catch (err) {
    console.error('[shippie:deploy] flushEvents failed', err);
  }
}

/**
 * A suspended app (admin takedown: dmca / policy_violation / spam) must not
 * publish a new version. Pure predicate so it's unit-testable without the
 * full deployStatic DB/R2/KV harness. A plain maker-cleanup archive (no
 * suspension reason) is NOT blocked.
 */
export function isDeployBlockedBySuspension(
  app: { isArchived?: boolean | null; suspensionReason?: string | null },
): boolean {
  return Boolean(app.isArchived && app.suspensionReason);
}

function failReport(slug: string, reason: string): DeployStaticResult {
  return {
    success: false,
    version: 0,
    files: 0,
    totalBytes: 0,
    preflight: {
      passed: false,
      findings: [],
      warnings: [],
      blockers: [{ rule: 'zip-extraction', severity: 'block', title: reason }],
      durationMs: 0,
    },
    liveUrl: '',
    reason,
  };
}

export function resolveDeployVisibilityScope(input: {
  inputVisibility?: DeployStaticInput['visibilityScope'];
  manifestVisibility?: string;
  existingVisibility?: string | null;
}): NonNullable<DeployStaticResult['visibilityScope']> {
  return normalizeVisibilityScope(
    input.inputVisibility ?? input.manifestVisibility ?? input.existingVisibility ?? 'unlisted',
  );
}

function normalizeVisibilityScope(value: string): NonNullable<DeployStaticResult['visibilityScope']> {
  if (value === 'private' || value === 'unlisted' || value === 'team') return value;
  if (value === 'local') return 'private';
  return 'public';
}

function unavailableSlugReason(slug: string, reason: string): string {
  if (reason === 'reserved' || reason === 'first_party') return `Slug '${slug}' is reserved.`;
  if (reason === 'retired_alias' || reason === 'legacy_redirect') {
    return `Slug '${slug}' is reserved as an existing app redirect.`;
  }
  return `Slug '${slug}' is already claimed by another maker.`;
}

function appHostFromPublicOrigin(publicOrigin: string, slug: string): string | null {
  try {
    return `${slug}.${new URL(publicOrigin).hostname}`;
  } catch {
    return null;
  }
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function connectionGuardConnectDomains(report: ConnectionGuardReport): string[] {
  return report.connections
    .filter((connection) => connection.destinations.includes('connect'))
    .map((connection) =>
      connection.protocol === 'wss:' ? `wss://${connection.host}` : connection.host,
    );
}

function emitSecurityScanEvents(
  emitter: DeployEventEmitter,
  securityReport: SecurityScanReport,
  filesToScan: number,
): void {
  emitter.emit({
    type: 'security_scan_started',
    filesToScan,
  });
  // Emit one event per finding so dashboard / stream consumers can
  // render incrementally. Capped to first 50 to keep the artifact
  // sane on pathological bundles.
  for (const finding of securityReport.findings.slice(0, 50)) {
    emitter.emit({
      type: 'secret_detected',
      rule: finding.rule,
      severity: finding.severity,
      location: finding.location,
      redacted: finding.snippet ?? '',
      reason: finding.reason,
    });
  }
  emitter.emit({
    type: 'security_scan_finished',
    blocks: securityReport.blocks,
    warns: securityReport.warns,
    infos: securityReport.infos,
  });
}

export function preflightWithSecurityBlocks(
  preflight: PreflightReport,
  securityReport: SecurityScanReport,
): PreflightReport {
  if (securityReport.blocks === 0) return preflight;
  const securityBlockers = securityReport.findings
    .filter((finding) => finding.severity === 'block')
    .map((finding) => ({
      rule: `security:${finding.rule}`,
      severity: 'block' as const,
      title: finding.title,
      detail: `${finding.location}: ${finding.reason}`,
    }));
  const findings = [...preflight.findings, ...securityBlockers];
  const blockers = [...preflight.blockers, ...securityBlockers];
  return {
    ...preflight,
    passed: false,
    findings,
    blockers,
  };
}

export function preflightWithLocalToolPolicyBlocks(
  preflight: PreflightReport,
  report: LocalToolPolicyReport,
): PreflightReport {
  if (report.blocks === 0) return preflight;
  const policyBlockers = report.findings
    .filter((finding) => finding.severity === 'block')
    .map((finding) => ({
      rule: `local-tool:${finding.id}`,
      severity: 'block' as const,
      title: finding.title,
      detail: `${finding.location}: ${finding.detail}`,
    }));
  const findings = [...preflight.findings, ...policyBlockers];
  const blockers = [...preflight.blockers, ...policyBlockers];
  return {
    ...preflight,
    passed: false,
    findings,
    blockers,
  };
}

export function preflightWithConnectionGuardBlocks(
  preflight: PreflightReport,
  report: ConnectionGuardReport,
): PreflightReport {
  if (report.blocks === 0) return preflight;
  const connectionBlockers = report.findings
    .filter((finding) => finding.severity === 'block')
    .map((finding) => ({
      rule: `connection-guard:${finding.id}`,
      severity: 'block' as const,
      title: finding.title,
      detail: `${finding.location}: ${finding.detail}`,
    }));
  const findings = [...preflight.findings, ...connectionBlockers];
  const blockers = [...preflight.blockers, ...connectionBlockers];
  return {
    ...preflight,
    passed: false,
    findings,
    blockers,
  };
}

function compactConnectionGuardForMeta(report: ConnectionGuardReport): Pick<
  ConnectionGuardReport,
  'schema' | 'passed' | 'summary' | 'blocks' | 'warns' | 'infos' | 'connections' | 'csp'
> {
  return {
    schema: report.schema,
    passed: report.passed,
    summary: report.summary,
    blocks: report.blocks,
    warns: report.warns,
    infos: report.infos,
    connections: report.connections,
    csp: report.csp,
  };
}

/**
 * Resolve the public live URL for a slug. Examples:
 *   publicOrigin = "https://shippie.app"        → "https://shippie.app/chiwit"
 *   publicOrigin = "https://next.shippie.app"   → "https://next.shippie.app/chiwit"
 *   publicOrigin = "http://localhost:5173"      → "http://localhost:5173/chiwit"
 */
export function resolveLiveUrl(publicOrigin: string, slug: string): string {
  return publicAppUrl(publicOrigin, slug);
}

export function resolveRuntimeSubdomainUrl(publicOrigin: string, slug: string): string {
  return runtimeSubdomainUrl(publicOrigin, slug);
}

/**
 * Lightweight HTML injection — adds the CSP meta tag, missing essentials
 * (viewport, charset, lang), Open Graph tags derived from the manifest,
 * and a stable favicon hint to every HTML file's <head>.
 *
 * Phase 2.4 of the master plan. Each piece is independent and idempotent:
 * if the maker already declared the tag we leave theirs alone.
 *
 * The PWA manifest <link> + Shippie SDK <script> are still injected at
 * runtime by the wrapper HTMLRewriter (see lib/server/wrapper/). That
 * keeps version bumps cheap — we don't rewrite those at build time.
 */
function injectIntoHtmlFiles(
  files: Map<string, Uint8Array>,
  cspMetaTag: string,
  manifest: ShippieJsonLite,
  _version: number,
): void {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  for (const [path, body] of files) {
    if (!path.endsWith('.html') && !path.endsWith('.htm')) continue;
    const original = decoder.decode(body);
    const updated = injectEssentials(original, cspMetaTag, manifest);
    if (updated !== original) {
      files.set(path, encoder.encode(updated));
    }
  }
}

/**
 * Apply the essential-tags injection. Pure function so we can unit-test.
 * Returns the original string unchanged when there's nothing to add.
 */
export function injectEssentials(
  html: string,
  cspMetaTag: string,
  manifest: ShippieJsonLite,
): string {
  let out = html;

  // 1. CSP — always inject (overrides any maker-supplied lax CSP).
  out = out.replace(/<head([^>]*)>/i, `<head$1>${cspMetaTag}\n`);

  // 2. Charset — inject if missing.
  if (!/<meta\s+[^>]*charset\s*=/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n  <meta charset="utf-8">`);
  }

  // 3. Viewport — inject/normalize. Without this, mobile renders
  // desktop-zoom; without max-scale/user-scalable, iOS zooms into
  // small form controls and leaves the PWA feeling like a web page.
  if (!/<meta\s+[^>]*name\s*=\s*["']viewport["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      `<head$1>\n  <meta name="viewport" content="${IMMERSIVE_VIEWPORT}">`,
    );
  } else {
    out = out.replace(
      /<meta\s+([^>]*name\s*=\s*["']viewport["'][^>]*)>/i,
      (tag) => tag.replace(/content\s*=\s*["'][^"']*["']/i, `content="${IMMERSIVE_VIEWPORT}"`),
    );
  }

  // 3b. Immersive phone baseline — keep maker design intact while making
  // every wrapped app behave less like a loose browser page on mobile.
  if (!/data-shippie-immersive-base/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n  ${IMMERSIVE_BASE_STYLE}`);
  }

  // 4. lang on <html> — only set if absent. Best-effort 'en' default.
  out = out.replace(/<html(?![^>]*\blang\s*=)([^>]*)>/i, '<html$1 lang="en">');

  // 5. Open Graph tags — only inject if NONE are present (so we don't
  //    fight a maker who set up their own social card).
  if (!/<meta\s+[^>]*property\s*=\s*["']og:/i.test(out)) {
    const ogTags = buildOpenGraphTags(manifest);
    if (ogTags) {
      out = out.replace(/<head([^>]*)>/i, `<head$1>${ogTags}`);
    }
  }

  // 6. theme-color — inject if missing. Drives Android Chrome's address-bar tint.
  if (!/<meta\s+[^>]*name\s*=\s*["']theme-color["']/i.test(out) && manifest.theme_color) {
    out = out.replace(
      /<head([^>]*)>/i,
      `<head$1>\n  <meta name="theme-color" content="${escapeAttr(manifest.theme_color)}">`,
    );
  }

  // 7. favicon / touch icon — stable wrapper-generated icons. If the maker
  //    provided either icon surface, leave their choice alone.
  if (!/<link\s+[^>]*rel\s*=\s*["'][^"']*(?:icon|apple-touch-icon)[^"']*["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      '<head$1>\n  <link rel="icon" href="/__shippie/icons/32.png" sizes="32x32">\n  <link rel="apple-touch-icon" href="/__shippie/icons/180.png">',
    );
  }

  // 8. iOS / Android standalone metas — make Add-to-Home-Screen launch in
  //    standalone mode (no browser chrome). Each tag is idempotent so a
  //    maker's existing tag wins. Title falls back to slug when manifest
  //    name is missing.
  if (!/<meta\s+[^>]*name\s*=\s*["']apple-mobile-web-app-capable["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      '<head$1>\n  <meta name="apple-mobile-web-app-capable" content="yes">',
    );
  }
  if (!/<meta\s+[^>]*name\s*=\s*["']apple-mobile-web-app-status-bar-style["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      '<head$1>\n  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    );
  }
  if (!/<meta\s+[^>]*name\s*=\s*["']apple-mobile-web-app-title["']/i.test(out)) {
    const title = manifest.name ?? manifest.slug ?? 'Shippie';
    out = out.replace(
      /<head([^>]*)>/i,
      `<head$1>\n  <meta name="apple-mobile-web-app-title" content="${escapeAttr(title)}">`,
    );
  }
  if (!/<meta\s+[^>]*name\s*=\s*["']mobile-web-app-capable["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      '<head$1>\n  <meta name="mobile-web-app-capable" content="yes">',
    );
  }

  return out;
}

function buildOpenGraphTags(manifest: ShippieJsonLite): string {
  const title = manifest.name ?? '';
  const description = manifest.description ?? manifest.tagline ?? '';
  const lines: string[] = [];
  if (title) {
    lines.push(`  <meta property="og:title" content="${escapeAttr(title)}">`);
    lines.push(`  <meta name="twitter:title" content="${escapeAttr(title)}">`);
  }
  if (description) {
    lines.push(`  <meta property="og:description" content="${escapeAttr(description)}">`);
    lines.push(`  <meta name="twitter:description" content="${escapeAttr(description)}">`);
    lines.push(`  <meta name="description" content="${escapeAttr(description)}">`);
  }
  lines.push('  <meta property="og:type" content="website">');
  lines.push('  <meta name="twitter:card" content="summary">');
  if (lines.length === 0) return '';
  return '\n' + lines.join('\n');
}

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Build the Phase 2 deploy report and persist it to R2.
 *
 * Order of work mirrors the existing pipeline so each step's status
 * reflects what actually happened in this deploy. Pure function aside
 * from the final R2 write — easy to unit-test if we factor it later.
 */
interface WriteDeployReportInput {
  db: ReturnType<typeof getDrizzleClient>;
  r2: R2Bucket;
  slug: string;
  appId: string;
  deployId: string;
  makerId: string;
  version: number;
  files: Map<string, Uint8Array>;
  routing: RouteModeDecision;
  kindProfile: ReturnType<typeof profileFromDetection> | null;
  manifest: ShippieJsonLite;
  remixSpec: RemixSpec;
  sourceMetadata: SourceMetadata;
  durationMs: number;
  totalBytes: number;
  preflight: PreflightReport;
  securityReport?: SecurityScanReport;
  localToolPolicy?: LocalToolPolicyReport;
  connectionGuard?: ConnectionGuardReport;
  emitter: DeployEventEmitter;
}

async function writeDeployReport(input: WriteDeployReportInput): Promise<void> {
  const report: DeployReport = emptyReport(input.slug, input.version);
  report.durationMs = input.durationMs;
  report.files = input.files.size;
  report.totalBytes = input.totalBytes;
  report.routing = input.routing;
  report.remixSpec = input.remixSpec;

  const steps: DeployStep[] = [];
  steps.push({
    id: 'extract',
    title: 'Extract bundle',
    status: 'ok',
    finishedAtMs: 0,
  });
  steps.push({
    id: 'preflight',
    title: 'Preflight checks',
    status: input.preflight.passed ? 'ok' : 'block',
    finishedAtMs: input.preflight.durationMs,
    notes: input.preflight.warnings.map((w) => w.title),
  });

  if (input.localToolPolicy) {
    report.localToolPolicy = {
      status: input.localToolPolicy.status,
      summary: input.localToolPolicy.summary,
      findings: input.localToolPolicy.findings,
      blocks: input.localToolPolicy.blocks,
      warns: input.localToolPolicy.warns,
      infos: input.localToolPolicy.infos,
      scannedFiles: input.localToolPolicy.scannedFiles,
      referenceDomains: input.localToolPolicy.referenceDomains,
      capabilityHints: input.localToolPolicy.capabilityHints,
    };
    steps.push({
      id: 'local_tool_policy',
      title: 'Local App policy',
      status:
        input.localToolPolicy.blocks > 0
          ? 'block'
          : input.localToolPolicy.warns > 0
            ? 'warn'
            : 'ok',
      finishedAtMs: input.durationMs,
      notes: [input.localToolPolicy.summary],
    });
  }

  if (input.connectionGuard) {
    report.connectionGuard = {
      schema: input.connectionGuard.schema,
      summary: input.connectionGuard.summary,
      findings: input.connectionGuard.findings,
      blocks: input.connectionGuard.blocks,
      warns: input.connectionGuard.warns,
      infos: input.connectionGuard.infos,
      scannedFiles: input.connectionGuard.scannedFiles,
      connections: input.connectionGuard.connections,
      csp: input.connectionGuard.csp,
    };
    steps.push({
      id: 'connection_guard',
      title: 'Connection Guard',
      status:
        input.connectionGuard.blocks > 0
          ? 'block'
          : input.connectionGuard.warns > 0
            ? 'warn'
            : 'ok',
      finishedAtMs: input.durationMs,
      notes: [input.connectionGuard.summary],
    });
  }

  // Security scan.
  let securityReport;
  try {
    securityReport = input.securityReport ?? runSecurityScan(input.files, null);
    if (!input.securityReport) {
      emitSecurityScanEvents(input.emitter, securityReport, input.files.size);
    }
    report.security = {
      findings: securityReport.findings,
      blocks: securityReport.blocks,
      warns: securityReport.warns,
      infos: securityReport.infos,
      scannedFiles: securityReport.scannedFiles,
      // Phase 4 Stage A — computed but maker-facing only.
      score: computeSecurityScore(securityReport),
    };
    steps.push({
      id: 'security_scan',
      title: 'Security scan',
      status:
        securityReport.blocks > 0
          ? 'block'
          : securityReport.warns > 0
            ? 'warn'
            : 'ok',
      finishedAtMs: input.durationMs,
      notes:
        securityReport.findings.length > 0
          ? [
              `${securityReport.blocks} block · ${securityReport.warns} warn · ${securityReport.infos} info`,
            ]
          : undefined,
    });
  } catch (err) {
    steps.push({
      id: 'security_scan',
      title: 'Security scan',
      status: 'skipped',
      finishedAtMs: input.durationMs,
      notes: [(err as Error).message],
    });
  }

  // Privacy audit.
  try {
    const allowedFeatureDomains = uniqueStrings([
      ...(input.manifest.allowed_connect_domains ?? []),
      ...(input.localToolPolicy?.referenceDomains ?? []),
    ]);
    const privacyReport = runPrivacyAudit(input.files, {
      allowedFeatureDomains,
    });
    report.privacy = {
      ...privacyReport,
      // Phase 4 Stage A — computed but maker-facing only.
      grade: computePrivacyGrade(privacyReport),
    };
    input.emitter.emit({
      type: 'privacy_audit_finished',
      trackers: privacyReport.counts.tracker,
      unknown: privacyReport.counts.unknown,
      feature: privacyReport.counts.feature,
      cdn: privacyReport.counts.cdn,
    });
    steps.push({
      id: 'privacy_audit',
      title: 'Privacy audit',
      status:
        privacyReport.counts.tracker > 0
          ? 'warn'
          : privacyReport.counts.unknown > 0
            ? 'warn'
            : 'ok',
      finishedAtMs: input.durationMs,
      notes:
        privacyReport.domains.length > 0
          ? [
              `${privacyReport.counts.tracker} tracker · ` +
                `${privacyReport.counts.feature} feature · ` +
                `${privacyReport.counts.cdn} cdn · ` +
                `${privacyReport.counts.unknown} unknown`,
            ]
          : undefined,
    });
  } catch (err) {
    steps.push({
      id: 'privacy_audit',
      title: 'Privacy audit',
      status: 'skipped',
      finishedAtMs: input.durationMs,
      notes: [(err as Error).message],
    });
  }

  // Kind classification — already ran upstream; reflect into the report.
  if (input.kindProfile) {
    report.kind = {
      detected: input.kindProfile.detectedKind,
      declared: input.kindProfile.declaredKind,
      public: input.kindProfile.publicKind,
      publicStatus: input.kindProfile.publicKindStatus,
      confidence: input.kindProfile.confidence,
      reasons: input.kindProfile.reasons,
    };
    steps.push({
      id: 'kind_classified',
      title: `Classified as ${input.kindProfile.publicKind}`,
      status: 'ok',
      finishedAtMs: input.durationMs,
    });
  } else {
    steps.push({
      id: 'kind_classified',
      title: 'Kind classification',
      status: 'skipped',
      finishedAtMs: input.durationMs,
    });
  }

  steps.push({
    id: 'upload',
    title: 'Upload to R2',
    status: 'ok',
    finishedAtMs: input.durationMs,
    notes: [`${input.files.size} files · ${input.totalBytes} bytes`],
  });

  // Phase 8 Localize V1 — detect transformable patterns and surface
  // them as offers. We do NOT modify the maker's bundle. Patches are
  // computed for inspection only; the maker reviews and accepts via
  // the dashboard.
  try {
    const allTransforms: LocalizeTransform[] = [
      'supabase-basic-queries',
      'supabase-storage-to-local-files',
      'authjs-to-local-identity',
    ];
    const patches = localize({ files: input.files, transforms: allTransforms });
    const offers = patches
      .filter((p) => p.fileChanges.length > 0 || p.newFiles.length > 0)
      .map((p) => ({
        transform: p.transform,
        fileChangeCount: p.fileChanges.length,
        newFileCount: p.newFiles.length,
        warnings: p.warnings,
        sampleFiles: p.fileChanges.slice(0, 3).map((c) => c.path),
      }));
    if (offers.length > 0) {
      report.localizeOffers = offers;
    }
  } catch (err) {
    console.error('[shippie:deploy] localize offers failed', err);
  }

  // Container commons package artifacts. This writes the metadata files plus
  // a verified portable archive containing the deployed app files, so the same
  // deploy can be installed from shippie.app, a Hub, or a local import.
  try {
    const packagePermissions = packagePermissionsFromManifest(input.manifest, input.slug, input.localToolPolicy);
    const packageTrustReport = packageTrustReportFromDeployReport(report);
    const packageDomains = await packageDomainsForApp(input.db, input.appId, input.slug);
    // Lock the data family to the immutable app id on first deploy so renames
    // never fork it (data-passport compatibility stays stable across renames).
    const stableDataFamily = await resolveStableDataFamily(
      input.db,
      input.appId,
      input.manifest.data_passport?.family,
    );
    const builtPackage = await buildShippiePackage({
      app: {
        // Package identity is the immutable DB app id — NOT `app_${slug}`, which
        // would change on rename. Legacy packages still carry the old id; reconcile
        // via packageIdCandidates() in @shippie/app-package-contract.
        id: input.appId,
        slug: input.slug,
        name: input.manifest.name,
        description: input.manifest.description ?? input.manifest.tagline,
        kind: report.kind.public,
        entry: 'app/index.html',
        createdAt: report.generatedAt,
        maker: {
          id: input.makerId,
          name: input.makerId,
        },
        domains: packageDomains,
        runtime: {
          standalone: true,
          container: packageTrustReport.containerEligibility !== 'standalone_only',
          hub: true,
          minimumSdk: '1.0.0',
        },
        surface: input.manifest.curation?.surface,
        visibility: input.manifest.visibility,
        tier: input.manifest.curation?.tier ?? 'production',
        spaces: input.manifest.spaces,
      },
      appFiles: input.files,
      version: {
        code: {
          version: String(input.version),
          channel: 'stable',
          packageHash: `sha256:${'0'.repeat(64)}`,
        },
        trust: {
          permissionsVersion: 1,
          externalDomains: packageTrustReport.privacy.externalDomains.map((d) => d.domain),
        },
        data: {
          schemaVersion: input.manifest.version ?? 1,
          family: stableDataFamily,
          schema: input.manifest.data_passport?.schema,
        },
      },
      permissions: packagePermissions,
      source: input.sourceMetadata,
      trustReport: packageTrustReport,
      deployReport: report,
      migrations: input.manifest.migrations ?? { operations: [] },
    });

    const archiveKey = packageArtifactKey(input.slug, input.version, `${builtPackage.packageHash}.shippie`);
    const archiveBytes = await createShippiePackageArchive(builtPackage);
    const metadataFiles = [...builtPackage.files.entries()].filter(([path]) => !path.startsWith('app/'));
    await Promise.all(
      [
        input.r2.put(archiveKey, archiveBytes, {
          httpMetadata: { contentType: 'application/vnd.shippie.package+json' },
        }),
        ...metadataFiles.map(([path, bytes]) =>
          input.r2.put(packageArtifactKey(input.slug, input.version, path), bytes, {
            httpMetadata: {
              contentType: path.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/octet-stream',
            },
          }),
        ),
      ],
    );

    report.package = {
      packageHash: builtPackage.packageHash,
      artifactPrefix: packageArtifactPrefix(input.slug, input.version),
      archiveKey,
      manifestKey: packageArtifactKey(input.slug, input.version, 'manifest.json'),
      metadataFiles: metadataFiles.length,
      totalPackageFiles: builtPackage.files.size,
    };

    const packageRecordValues = {
      appId: input.appId,
      deployId: input.deployId,
      version: String(input.version),
      channel: 'stable',
      packageHash: builtPackage.packageHash,
      artifactPrefix: report.package.artifactPrefix,
      manifestPath: report.package.manifestKey,
      permissionsPath: packageArtifactKey(input.slug, input.version, 'permissions.json'),
      trustReportPath: packageArtifactKey(input.slug, input.version, 'trust-report.json'),
      sourcePath: packageArtifactKey(input.slug, input.version, 'source.json'),
      deployReportPath: deployReportKey(input.slug, input.version),
      containerEligibility: packageTrustReport.containerEligibility,
    };
    await input.db
      .insert(schema.appPackages)
      .values(packageRecordValues)
      .onConflictDoUpdate({
        target: [schema.appPackages.deployId],
        set: packageRecordValues,
      });

    steps.push({
      id: 'package_artifact',
      title: 'Package artifact',
      status: 'ok',
      finishedAtMs: input.durationMs,
      notes: [`${metadataFiles.length} metadata files + archive · ${builtPackage.packageHash}`],
    });
  } catch (err) {
    steps.push({
      id: 'package_artifact',
      title: 'Package artifact',
      status: 'warn',
      finishedAtMs: input.durationMs,
      notes: [(err as Error).message],
    });
  }

  // Health check — runs in critical path; lightweight (manifest/SW/asset
  // resolution + installability hints). Full Lighthouse is async per the
  // master plan and not done here.
  try {
    const health = runHealthCheck(input.files);
    const failed = health.items.filter((i) => i.severity === 'fail').length;
    const warned = health.items.filter((i) => i.severity === 'warn').length;
    input.emitter.emit({
      type: 'health_check_finished',
      passed: health.passed,
      warnings: warned,
      failures: failed,
    });
    steps.push({
      id: 'health_check',
      title: 'Health check',
      status: failed > 0 ? 'block' : warned > 0 ? 'warn' : 'ok',
      finishedAtMs: input.durationMs,
      notes: [
        `${health.items.length} checks · ${warned} warn · ${failed} fail`,
        ...health.items
          .filter((i) => i.severity !== 'ok')
          .slice(0, 4)
          .map((i) => `${i.severity}: ${i.title}`),
      ],
    });
  } catch (err) {
    steps.push({
      id: 'health_check',
      title: 'Health check',
      status: 'skipped',
      finishedAtMs: input.durationMs,
      notes: [(err as Error).message],
    });
  }

  steps.push({
    id: 'deploy_live',
    title: 'Deploy live',
    status: 'ok',
    finishedAtMs: input.durationMs,
  });

  report.steps = steps;
  report.generatedAt = new Date().toISOString();

  await input.r2.put(deployReportKey(input.slug, input.version), JSON.stringify(report), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
}

export function packagePermissionsFromManifest(
  manifest: ShippieJsonLite,
  slug: string,
  localToolPolicy?: LocalToolPolicyReport,
): AppPermissions {
  const allowedDomains = uniqueStrings([
    ...(manifest.allowed_connect_domains ?? []),
    ...(localToolPolicy?.referenceDomains ?? []),
  ]).map((domain) => domain.toLowerCase());
  const capabilities: AppPermissions['capabilities'] = {
    localDb: { enabled: true, namespace: slug },
    localFiles: { enabled: true, namespace: slug },
    feedback: { enabled: true },
    analytics: { enabled: true, mode: 'aggregate-only' },
  };

  if (allowedDomains.length > 0) {
    capabilities.network = {
      allowedDomains,
      declaredPurpose: Object.fromEntries(
        allowedDomains.map((domain) => [domain, 'Declared external feature connection']),
      ),
    };
  }

  // TODO(5.1.3): When a maker declares `permissions.media`, use only what
  // they declare (least privilege). When absent, default to the prior
  // blanket so existing maker apps calling getUserMedia()/geolocation
  // without declaring don't break. Once the maker ecosystem matures,
  // remove the blanket default and require explicit declaration.
  const declaredMedia = manifest.permissions?.media;
  if (declaredMedia && declaredMedia.length > 0) {
    const media = mediaFromPermissionTokens(declaredMedia);
    if (media) capabilities.media = media;
  } else {
    // Non-regressive blanket: existing maker apps keep camera/mic/geo.
    capabilities.media = { camera: true, microphone: true, geolocation: true };
  }

  return {
    schema: SHIPPIE_PERMISSIONS_SCHEMA,
    capabilities,
  };
}

interface VerifiedDomainRow {
  domain: string;
  isCanonical: boolean;
}

async function packageDomainsForApp(
  db: ReturnType<typeof getDrizzleClient>,
  appId: string,
  slug: string,
): Promise<PackageDomains> {
  const rows = await db
    .select({
      domain: schema.customDomains.domain,
      isCanonical: schema.customDomains.isCanonical,
    })
    .from(schema.customDomains)
    .where(and(eq(schema.customDomains.appId, appId), isNotNull(schema.customDomains.verifiedAt)));
  return packageDomainsFromVerifiedRows(slug, rows);
}

export function packageDomainsFromVerifiedRows(
  _slug: string,
  rows: readonly VerifiedDomainRow[],
): PackageDomains {
  const urls = rows
    .map((row) => ({
      ...row,
      url: `https://${row.domain}`,
    }))
    .sort((a, b) => a.domain.localeCompare(b.domain));
  const canonical = urls.find((row) => row.isCanonical)?.url;
  const custom = urls
    .map((row) => row.url)
    .filter((url) => url !== canonical);
  return {
    ...(canonical ? { canonical } : {}),
    ...(custom.length > 0 ? { custom } : {}),
  };
}

function packageTrustReportFromDeployReport(report: DeployReport): TrustReport {
  return {
    kind: {
      detected: report.kind.detected,
      status: report.kind.publicStatus,
      reasons: report.kind.reasons,
    },
    security: {
      stage: 'maker-facing',
      score: report.security.score?.value ?? null,
      findings: report.security.findings.map((finding) => `${finding.severity}: ${finding.title}`),
    },
    privacy: {
      grade: report.privacy.grade?.grade ?? null,
      externalDomains: report.privacy.domains.map((domain) => ({
        domain: domain.host,
        purpose: domain.category,
        personalData: domain.category === 'tracker',
      })),
    },
    containerEligibility: containerEligibilityFromDeployReport(report),
  };
}

export function containerEligibilityFromDeployReport(
  report: Pick<DeployReport, 'kind' | 'security' | 'privacy'>,
): ContainerEligibility {
  const score = report.security.score?.value ?? null;
  const grade = report.privacy.grade?.grade ?? null;

  if (report.security.blocks > 0 || grade === 'F' || (score !== null && score < 70)) {
    return 'blocked';
  }

  if (
    report.kind.detected === 'cloud' ||
    grade === 'C' ||
    score === null ||
    score < 90
  ) {
    return 'standalone_only';
  }

  if (grade === 'A+' || grade === 'A' || grade === 'B') {
    return 'compatible';
  }

  return 'standalone_only';
}

interface ResolvedLineageValues {
  templateId: string | null;
  parentAppId: string | null;
  parentVersion: string | null;
  sourceRepo: string | null;
  sourceCommit: string | null;
  license: string | null;
  remixAllowed: boolean;
}

function resolveLineageValues(
  manifest: ShippieJsonLite,
  override: DeployLineageOverride | undefined,
  existing: ResolvedLineageValues | null,
  githubRepo: string | null,
): ResolvedLineageValues {
  return {
    templateId: manifest.template_id ?? override?.templateId ?? existing?.templateId ?? null,
    parentAppId: manifest.parent_app_id ?? override?.parentAppId ?? existing?.parentAppId ?? null,
    parentVersion: manifest.parent_version ?? override?.parentVersion ?? existing?.parentVersion ?? null,
    sourceRepo: manifest.source_repo ?? override?.sourceRepo ?? existing?.sourceRepo ?? githubRepo ?? null,
    sourceCommit: manifest.source_commit ?? override?.sourceCommit ?? existing?.sourceCommit ?? null,
    license: manifest.license ?? override?.license ?? existing?.license ?? null,
    remixAllowed: manifest.remix_allowed ?? override?.remixAllowed ?? existing?.remixAllowed ?? false,
  };
}

export function isSelfRemixLineage(parentAppId: string | null | undefined, appId: string): boolean {
  return Boolean(parentAppId && parentAppId === appId);
}

function sourceMetadataFromLineage(lineage: ResolvedLineageValues): SourceMetadata {
  const license = lineage.license ?? 'UNLICENSED';
  const sourceAvailable = Boolean(lineage.sourceRepo);
  const remixAllowed = Boolean(lineage.remixAllowed && sourceAvailable && lineage.license);

  return {
    license,
    repo: lineage.sourceRepo ?? undefined,
    sourceAvailable,
    remix: {
      allowed: remixAllowed,
      commercialUse: remixAllowed,
      attributionRequired: true,
    },
    lineage: {
      template: lineage.templateId ?? undefined,
      parentAppId: lineage.parentAppId,
      forkedFromVersion: lineage.parentVersion,
    },
  };
}
