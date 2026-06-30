import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { CityRow } from '../db/schema.ts';
import { upsertCity, listCities } from '../db/queries.ts';
import type { CityGuide } from '../data/seed-guides.ts';
import { cachedGuideMatchesPassport, readCachedGuide, serializeCachedGuide } from './guide-cache.ts';

export type ExpandKind = 'gem' | 'food' | 'tip';

export interface ExpandArgs {
  city: string;
  country: string;
  kind: ExpandKind;
  title: string;
  context: string;
}

export type ExpandResult = { ok: true; text: string } | { ok: false };

/**
 * Call the expand endpoint to get 2–4 sentence practical detail on a guide item.
 * Returns { ok: true, text } on success, { ok: false } on any error.
 * Never throws.
 */
export async function expandDetail(args: ExpandArgs): Promise<ExpandResult> {
  try {
    const res = await fetch('/api/apps/wayfarer/expand', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json() as { text?: string };
    if (typeof data.text !== 'string' || !data.text.trim()) return { ok: false };
    return { ok: true, text: data.text };
  } catch {
    return { ok: false };
  }
}

export type GuideSuccess = { ok: true; city: CityRow; guide: CityGuide };
export type GuideFailure = { ok: false; reason: 'offline' | 'failed' };
export type GuideResult = GuideSuccess | GuideFailure;

/**
 * Return city + guide. Cached in local-db → no network call if guide_json exists.
 *
 * Returns a discriminated result:
 *   { ok: true, city, guide }   — success (cached or freshly generated)
 *   { ok: false, reason }       — failure:
 *     'offline' — fetch threw (network rejection)
 *     'failed'  — HTTP non-200 response from the server
 *
 * @param preferences  Optional interest slugs (e.g. ["food","coffee"]).
 *   When provided, the generated guide's last 5 local_tips are tailored to those
 *   interests. Preferences are ONLY sent for new/uncached guides — cached guides
 *   keep their existing tips.
 */
export async function getOrGenerateGuide(
  db: ShippieLocalDb,
  citySpec: { name: string; country: string; colour: string },
  passportCode: string,
  preferences: string[] = [],
): Promise<GuideResult> {
  // Check if city already cached (by name)
  const cities = await listCities(db);
  const existing = cities.find((c) => c.name.toLowerCase() === citySpec.name.toLowerCase());

  const cached = readCachedGuide(existing?.guide_json);
  if (existing && cached && cachedGuideMatchesPassport(cached, passportCode)) {
    return { ok: true, city: existing, guide: cached.guide };
  }

  // Fetch from platform API
  let res: Response;
  try {
    res = await fetch('/api/apps/wayfarer/city-guide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        city: citySpec.name,
        country: citySpec.country,
        passportCode,
        ...(preferences.length > 0 ? { preferences } : {}),
      }),
    });
  } catch {
    // Network rejection (offline, DNS failure, etc.)
    return { ok: false, reason: 'offline' };
  }

  if (!res.ok) {
    return { ok: false, reason: 'failed' };
  }

  const data = await res.json() as { guide: CityGuide };
  const city = await upsertCity(db, {
    id: existing?.id,
    name: citySpec.name,
    country: citySpec.country,
    colour: citySpec.colour,
    tagline: data.guide.tagline ?? null,
    vibe: data.guide.vibe ?? null,
    guide_json: serializeCachedGuide(data.guide, passportCode),
    generated_at: new Date().toISOString(),
  });
  return { ok: true, city, guide: data.guide };
}
