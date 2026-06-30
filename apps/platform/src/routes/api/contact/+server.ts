/**
 * Platform-level contact / help form.
 *
 * No app slug required — routes to hello@shippie.app and, if available,
 * persists a Shippie Shell feedback item for the admin inbox. This is separate
 * from /__shippie/feedback which is app-scoped (requires app_id FK).
 */
import { json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { checkRateLimit, checkRateLimitDurable, clientKey } from '$lib/server/wrapper/rate-limit';
import { ensureShellAppSeeded, SHELL_APP_SLUG } from '$lib/util/shippie-shell';
import { getDrizzleClient, schema } from '$server/db/client';
import { moderateFeedback } from '$server/moderation/feedback';

const ALLOWED_TYPES = new Set(['bug', 'idea', 'praise', 'help', 'other']);
const MAX_LEN = 4000;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function contactTitle(type: string): string {
  switch (type) {
    case 'bug':
      return 'Platform issue';
    case 'idea':
      return 'Platform idea';
    case 'praise':
      return 'Platform praise';
    case 'help':
      return 'Help request';
    default:
      return 'Platform contact';
  }
}

export const POST: RequestHandler = async ({ request, platform, locals }) => {
  const ip = clientKey(request);
  const kv = platform?.env?.CACHE;
  // Durable cross-isolate rate limit (hard cap) in prod where CACHE is bound;
  // fall back to the per-isolate in-memory limiter in dev/tests so the contact
  // form is never left fully unprotected.
  const rl = kv
    ? await checkRateLimitDurable({ kv, key: `contact:${ip}`, limit: 5, windowMs: 60_000 })
    : checkRateLimit({ key: `contact:${ip}`, limit: 5, windowMs: 60_000 });
  if (!rl.ok) {
    return json({ error: 'rate_limited' }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') return json({ error: 'invalid_body' }, { status: 400 });

  const { type, message } = body as Record<string, unknown>;
  if (!type || typeof type !== 'string' || !ALLOWED_TYPES.has(type)) {
    return json({ error: 'invalid_type' }, { status: 400 });
  }
  const text = typeof message === 'string' ? message.trim().slice(0, MAX_LEN) : '';
  if (!text) return json({ error: 'message_required' }, { status: 400 });

  const userId = locals.user?.id ?? null;
  const userEmail = locals.user?.email ?? 'anonymous';
  const env = platform?.env;

  if (env?.DB) {
    try {
      await ensureShellAppSeeded(env.DB);
      const db = getDrizzleClient(env.DB);
      const [app] = await db
        .select({ id: schema.apps.id })
        .from(schema.apps)
        .where(eq(schema.apps.slug, SHELL_APP_SLUG))
        .limit(1);

      if (app) {
        const title = contactTitle(type);
        const moderation = moderateFeedback({
          type,
          title,
          body: text,
          rating: null,
        });
        await db.insert(schema.feedbackItems).values({
          appId: app.id,
          userId,
          type,
          status: moderation.status,
          title,
          body: text,
          externalUserDisplay: userEmail === 'anonymous' ? null : userEmail,
          metadata: {
            source: 'platform_contact',
            route: request.headers.get('referer') ?? null,
            moderation_flags: moderation.flags,
          },
        });
        if (moderation.status === 'open') {
          await db
            .update(schema.apps)
            .set({ feedbackOpenCount: sql`${schema.apps.feedbackOpenCount} + 1` })
            .where(eq(schema.apps.id, app.id));
        }
      }
    } catch (err) {
      console.error('[api/contact] admin inbox persistence failed', err);
    }
  }

  if (env?.EMAIL) {
    const from = env.AUTH_EMAIL_FROM?.trim() || 'shippie <noreply@shippie.app>';
    try {
      const safeEmail = escapeHtml(userEmail);
      const safeText = escapeHtml(text).replace(/\n/g, '<br>');
      await env.EMAIL.send({
        to: 'hello@shippie.app',
        from,
        subject: `[Shippie] Contact: ${type}`,
        text: `From: ${userEmail}\nType: ${type}\n\n${text}`,
        html: `<p><strong>From:</strong> ${safeEmail} (user id: ${escapeHtml(userId ?? 'anon')})</p><p><strong>Type:</strong> ${type}</p><p>${safeText}</p>`,
      });
    } catch (err) {
      console.error('[api/contact] email failed', err);
      // Don't surface email errors to users — still acknowledge the submit.
    }
  } else {
    const flavor = env?.SHIPPIE_ENV ?? 'development';
    if (flavor === 'production') {
      console.warn('[api/contact] EMAIL binding missing in production; contact submit acknowledged without log body', {
        type,
        signedIn: Boolean(userId),
      });
    } else {
      console.log('[api/contact] contact form submit', { type, userEmail, text: text.slice(0, 120) });
    }
  }

  return json({ ok: true });
};
