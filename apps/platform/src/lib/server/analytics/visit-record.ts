/**
 * Anonymous app-visit recorder (privacy-first).
 *
 * Records ONE row per (app, day, device, browser, visitor) for top-level
 * document loads on the serve path — so it captures every visitor, not just
 * SDK-instrumented apps. Runs in the background (waitUntil) so it adds zero
 * latency to serving, and never throws into the serve path.
 *
 * Privacy invariants:
 *  - The visitor id is SHA-256(daily-salt : slug : ip : user-agent). The IP and
 *    UA are hash INPUTS only — never stored. The salt is derived from a server
 *    secret + the UTC day, so it rotates daily (no cross-day linkage) and is
 *    irreversible without the secret. The slug is mixed in, so the same person
 *    on two apps gets unlinkable hashes (no cross-app tracking).
 *  - Only coarse device/browser CLASSES are stored (low-cardinality buckets),
 *    never the raw UA.
 *  - The operator's own traffic is excluded (owner marker).
 */
import { eq } from 'drizzle-orm';
import { getDrizzleClient, schema } from '../db/client';
import { sha256Hex } from '../crypto/sha256';
import { isOwnerRequest } from './owner-marker';
import type { WrapperContext } from '../wrapper/env';

export type DeviceClass = 'mobile' | 'tablet' | 'desktop';
export type BrowserClass = 'chromium' | 'safari' | 'firefox' | 'other';

export function classifyDevice(ua: string): DeviceClass {
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return 'mobile';
  if (/Android/i.test(ua)) return 'tablet'; // Android without "Mobile" → tablet
  return 'desktop';
}

export function classifyBrowser(ua: string): BrowserClass {
  if (/Firefox\/|FxiOS\//i.test(ua)) return 'firefox';
  // Edge/Chrome/Opera/Brave/CriOS are all Chromium engines.
  if (/Edg\/|EdgiOS\/|Chrome\/|Chromium\/|CriOS\/|OPR\/|OPiOS\//i.test(ua)) return 'chromium';
  if (/Safari\//i.test(ua)) return 'safari'; // genuine Safari (Chromium matched above)
  return 'other';
}

/** Only count top-level navigations, not asset subresources or fetch/XHR. */
export function isDocumentNavigation(request: Request): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const dest = request.headers.get('sec-fetch-dest');
  if (dest) return dest === 'document';
  // Older clients without Sec-Fetch-Dest: fall back to the Accept header.
  return (request.headers.get('accept') ?? '').includes('text/html');
}

export async function recordAppVisit(ctx: WrapperContext): Promise<void> {
  try {
    const { request, env, slug } = ctx;
    if (!env.DB || !env.AUTH_SECRET) return;
    if (!isDocumentNavigation(request)) return;
    if (await isOwnerRequest(request, env.AUTH_SECRET)) return;

    const ua = request.headers.get('user-agent') ?? '';
    const ip =
      request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? '';
    const day = new Date().toISOString().slice(0, 10);
    const salt = await sha256Hex(`${env.AUTH_SECRET}:visit-salt:${day}`);
    const visitorHash = await sha256Hex(`${salt}:${slug}:${ip}:${ua}`);

    const db = getDrizzleClient(env.DB);
    const app = await db.query.apps.findFirst({
      where: eq(schema.apps.slug, slug),
      columns: { id: true },
    });
    if (!app) return;

    await db
      .insert(schema.appVisitsDaily)
      .values({
        appId: app.id,
        day,
        deviceClass: classifyDevice(ua),
        browserClass: classifyBrowser(ua),
        visitorHash,
      })
      .onConflictDoNothing();
  } catch (err) {
    console.error('[analytics:visit] record failed', err);
  }
}
