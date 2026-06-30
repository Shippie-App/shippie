import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseFrankfurter } from '$lib/server/wayfarer/rates.ts';

export const GET: RequestHandler = async ({ url }) => {
  const from = url.searchParams.get('from') ?? 'GBP';
  const to = url.searchParams.get('to') ?? '';
  if (!to) return json({ error: 'to is required' }, { status: 400 });

  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${from}&to=${to}`);
    if (!res.ok) return json({ error: 'upstream error' }, { status: 502 });
    const raw = await res.json();
    const parsed = parseFrankfurter(raw);
    return json(parsed);
  } catch {
    return json({ error: 'malformed' }, { status: 502 });
  }
};
