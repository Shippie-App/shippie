import { describe, expect, test } from 'vitest';
import { remixEligibilityForSlug, publicRemixInfoForSlug } from './eligibility';
import { remixHandoffForSlug } from './handoff';
import { GET } from '../../../routes/api/apps/[slug]/remix/+server';

// Guard: Remix is disabled as a product feature ($server/flags REMIX_ENABLED =
// false). No remix surface may be reachable while it is off. A DB stub that
// throws on any query proves the flag short-circuits before any data access —
// no app, first-party or otherwise, is ever evaluated as remixable.
const explodingDb = new Proxy(
  {},
  {
    get() {
      throw new Error('remix disabled: must not query the database');
    },
  },
) as never;

describe('remix feature disabled (REMIX_ENABLED = false)', () => {
  test('remixEligibilityForSlug reports the feature is disabled, without querying', async () => {
    await expect(remixEligibilityForSlug(explodingDb, 'coffee')).resolves.toEqual({
      ok: false,
      reason: 'Remix is currently disabled.',
    });
  });

  test('publicRemixInfoForSlug never marks an app remixable', async () => {
    const info = await publicRemixInfoForSlug(explodingDb, 'coffee');
    expect(info.remixAvailable).toBe(false);
    expect(info.sourceRepo).toBeNull();
    expect(info.license).toBeNull();
  });

  test('remixHandoffForSlug refuses the handoff', async () => {
    const handoff = await remixHandoffForSlug(explodingDb, 'coffee', { reservedSlugs: new Set() });
    expect(handoff.ok).toBe(false);
  });

  test('GET /api/apps/[slug]/remix returns 404 (endpoint does not exist publicly)', async () => {
    const event = {
      params: { slug: 'coffee' },
      platform: { env: { DB: {} } },
    } as unknown as Parameters<typeof GET>[0];
    await expect(GET(event)).rejects.toMatchObject({ status: 404 });
  });
});
