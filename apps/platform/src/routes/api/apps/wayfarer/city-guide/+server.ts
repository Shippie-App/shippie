import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveGuideGateway, type WayfarerGuideEnv } from '$lib/server/wayfarer/gateway.ts';
import { buildGuidePrompt, parseGuide } from '$lib/server/wayfarer/guide.ts';

export const POST: RequestHandler = async ({ request, platform }) => {
  const body = await request.json() as { city?: string; country?: string; passportCode?: string; preferences?: string[] };
  const { city, country, passportCode = 'GB', preferences = [] } = body;

  if (!city || !country) {
    return json({ error: 'city and country are required' }, { status: 400 });
  }

  const env = (platform?.env ?? {}) as WayfarerGuideEnv;
  const gateway = resolveGuideGateway(env);

  if (!gateway) {
    return json({ error: 'unavailable' }, { status: 503 });
  }

  // The model is non-deterministic; a single bad/truncated generation shouldn't
  // fail the user. Try up to 3 times and take the first that parses.
  const prompt = buildGuidePrompt(city, country, passportCode, preferences);
  for (let attempt = 0; attempt < 3; attempt++) {
    let raw: string;
    try {
      raw = await gateway.complete(prompt, {
        taskKey: 'generate',
        cacheKey: `${city}:${country}:${passportCode}:${preferences.join('|')}`.toLowerCase(),
        // Only let the router cache/return a guide that actually parses — stops a
        // truncated draft from poisoning the 14-day cache for this city.
        validate: (text) => parseGuide(text, city) !== null,
      });
    } catch {
      return json({ error: 'gateway error' }, { status: 502 });
    }
    const guide = parseGuide(raw, city);
    if (guide) return json({ guide });
    console.error(
      `[wayfarer-guide] parse miss for ${city} (attempt ${attempt + 1}, ${raw.length} chars):`,
      JSON.stringify(raw.slice(0, 240)),
    );
  }
  return json({ error: 'malformed' }, { status: 502 });
};
