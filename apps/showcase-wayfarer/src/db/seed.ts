import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { ensureSchema, upsertCity, listCities } from './queries.ts';
import { SEED_GUIDES, SEED_CITIES } from '../data/seed-guides.ts';

export async function seedIfEmpty(db: ShippieLocalDb): Promise<void> {
  await ensureSchema(db);
  const existing = await listCities(db);
  const existingNames = new Set(existing.map((c) => c.name.toLowerCase()));

  for (const c of SEED_CITIES) {
    if (existingNames.has(c.name.toLowerCase())) continue; // already present
    await upsertCity(db, {
      id: c.id,
      name: c.name,
      country: c.country,
      colour: c.colour,
      tagline: SEED_GUIDES[c.guide]?.tagline ?? null,
      vibe: SEED_GUIDES[c.guide]?.vibe ?? null,
      guide_json: JSON.stringify(SEED_GUIDES[c.guide]),
      generated_at: new Date().toISOString(),
    });
  }

}
