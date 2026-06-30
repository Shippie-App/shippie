/**
 * /__shippie/analytics — batch analytics ingestion endpoint.
 *
 * Persists wrapper-side SDK events to the `analytics_events` D1 table.
 * Per-(slug, ip) sliding-window rate limit, capped batch size, all writes
 * idempotent on uuid PK. Errors per-event are swallowed so one bad row
 * doesn't 500 the whole batch.
 */
import type { WrapperContext } from '../env';
import { checkRateLimit, clientKey } from '../rate-limit';
import { getDrizzleClient, schema } from '../../db/client';
import { eq } from 'drizzle-orm';
import { ensureShellAppSeeded, SHELL_APP_SLUG } from '../../../util/shippie-shell';
import { sanitizeAnalyticsEvent, type RawAnalyticsEvent, type SanitizedAnalyticsEvent } from '../../analytics/sanitize';
import { ensureFirstPartyAnalyticsApp } from '../../analytics/first-party';
import { isOwnerRequest } from '../../analytics/owner-marker';

interface SdkEvent extends RawAnalyticsEvent {
  ts?: number;
  identify?: boolean;
}

type PlatformEvent = SanitizedAnalyticsEvent;

function normalize(e: SdkEvent): PlatformEvent | null {
  return sanitizeAnalyticsEvent(e);
}

function isMissingAnalyticsSchemaError(err: unknown): boolean {
  const message = String(err instanceof Error ? err.message : err);
  return /(?:D1_ERROR: )?no such table: (?:users|apps|analytics_events)/i.test(message);
}

function skippedForMissingSchema(ctx: WrapperContext, received: number, dropped: number, err: unknown): Response {
  const reason = err instanceof Error ? err.message : String(err);
  console.warn('[wrapper:analytics] analytics schema missing; accepting batch without persistence', { slug: ctx.slug, reason });
  return Response.json(
    {
      success: true,
      slug: ctx.slug,
      received,
      ingested: 0,
      dropped,
      skipped: 'analytics_schema_missing',
      traceId: ctx.traceId,
    },
    { status: 202 },
  );
}

export async function handleAnalytics(ctx: WrapperContext): Promise<Response> {
  if (ctx.request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  // Exclude the operator's own traffic: ack without persisting.
  if (await isOwnerRequest(ctx.request, ctx.env.AUTH_SECRET)) {
    return Response.json({ success: true, ingested: 0, skipped: 'owner', traceId: ctx.traceId });
  }
  const body = (await ctx.request.json().catch(() => ({}))) as { events?: SdkEvent[] };
  const raw = Array.isArray(body.events) ? body.events : [];
  if (raw.length === 0) return Response.json({ success: true, received: 0, ingested: 0 });
  if (raw.length > 50) return Response.json({ success: false, error: 'batch_too_large' }, { status: 400 });

  const events = raw.map(normalize).filter((e): e is PlatformEvent => e !== null);
  if (events.length === 0) {
    return Response.json({ success: true, received: raw.length, ingested: 0, dropped: raw.length });
  }

  const rl = checkRateLimit({
    key: `analytics:${ctx.slug}:${clientKey(ctx.request)}`,
    limit: 100,
    windowMs: 60_000,
  });
  if (!rl.ok) {
    return Response.json(
      { success: false, error: 'rate_limited', retry_after_ms: rl.retryAfterMs },
      {
        status: 429,
        headers: { 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) },
      },
    );
  }

  // Resolve slug → app_id (FK on analytics_events).
  const db = getDrizzleClient(ctx.env.DB);
  // Shell-origin requests come from the platform itself (install nudge,
  // viewport mode, SW update, keyboard signals). Self-heal the synthetic
  // shell user + app row so the FK resolves on fresh D1 instances where
  // migration 0034 hasn't applied yet.
  let app: { id: string } | undefined;
  try {
    if (ctx.slug === SHELL_APP_SLUG) {
      await ensureShellAppSeeded(ctx.env.DB);
    }
    app = await db.query.apps.findFirst({
      where: eq(schema.apps.slug, ctx.slug),
      columns: { id: true },
    });
    if (!app && (await ensureFirstPartyAnalyticsApp(ctx.env.DB, ctx.slug))) {
      app = await db.query.apps.findFirst({
        where: eq(schema.apps.slug, ctx.slug),
        columns: { id: true },
      });
    }
  } catch (err) {
    if (isMissingAnalyticsSchemaError(err)) {
      return skippedForMissingSchema(ctx, raw.length, events.length, err);
    }
    throw err;
  }
  if (!app) return Response.json({ success: false, error: 'unknown_app', slug: ctx.slug }, { status: 404 });

  let ingested = 0;
  try {
    await db.insert(schema.analyticsEvents).values(
      events.map((e) => ({
        appId: app.id,
        userId: e.userId,
        sessionId: e.sessionId,
        eventName: e.eventName,
        properties: e.properties,
        url: e.url,
        referrer: e.referrer,
      })),
    );
    ingested = events.length;
  } catch (err) {
    if (isMissingAnalyticsSchemaError(err)) {
      return skippedForMissingSchema(ctx, raw.length, events.length, err);
    }
    console.error('[wrapper:analytics] insert failed', { slug: ctx.slug, err });
    return Response.json({ success: false, error: 'insert_failed' }, { status: 500 });
  }

  return Response.json({
    success: true,
    slug: ctx.slug,
    received: raw.length,
    ingested,
    dropped: raw.length - events.length,
    traceId: ctx.traceId,
  });
}
