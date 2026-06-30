import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveGuideGateway, type WayfarerGuideEnv } from '$lib/server/wayfarer/gateway.ts';
import { buildExpandPrompt, extractExpandText, type ExpandKind } from '$lib/server/wayfarer/expand.ts';

const VALID_KINDS = new Set<string>(['gem', 'food', 'tip']);

export const POST: RequestHandler = async ({ request, platform }) => {
  const body = await request.json() as {
    city?: string;
    country?: string;
    kind?: string;
    title?: string;
    context?: string;
  };

  const { city, country, kind, title, context = '' } = body;

  if (!city || !country || !title) {
    return json({ error: 'city, country, and title are required' }, { status: 400 });
  }
  if (!kind || !VALID_KINDS.has(kind)) {
    return json({ error: 'kind must be one of: gem, food, tip' }, { status: 400 });
  }

  const env = (platform?.env ?? {}) as WayfarerGuideEnv;
  const gateway = resolveGuideGateway(env);

  if (!gateway) {
    return json({ error: 'unavailable' }, { status: 503 });
  }

  const prompt = buildExpandPrompt({
    city,
    country,
    kind: kind as ExpandKind,
    title,
    context,
  });

  let raw: string;
  try {
    raw = await gateway.complete(prompt);
  } catch {
    return json({ error: 'gateway error' }, { status: 502 });
  }

  const text = extractExpandText(raw);
  if (!text) {
    return json({ error: 'empty response' }, { status: 502 });
  }

  return json({ text });
};
