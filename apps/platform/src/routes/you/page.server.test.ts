/**
 * /you/+page.server load — "Your drops" contract (WS-E).
 *
 * Asserts the holistic /you loader returns the signed-in user's drops in the
 * compact YouDropRow shape, and that it is OWNER-SCOPED: listUserDrops is
 * always called with the parent()'s user.id, so a second user's drops can
 * never leak into this user's load. The DB query bodies (browsePublic, the
 * drizzle selects) are mocked at the module boundary — listUserDrops's own SQL
 * is covered by service.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listUserDrops = vi.fn();

vi.mock('$server/drops/service', () => ({
  listUserDrops,
}));

vi.mock('$server/db/queries/apps', () => ({
  browsePublic: vi.fn(async () => []),
}));

// Drizzle client: a chainable stub whose terminal awaited value is [] for the
// maker-apps and feedback selects. We only care about the drops branch here.
vi.mock('$server/db/client', () => {
  const chain = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    innerJoin: () => chain,
    limit: () => chain,
    then: (resolve: (v: unknown[]) => unknown) => resolve([]),
  };
  return {
    getDrizzleClient: () => chain,
    schema: new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) }),
  };
});

vi.mock('$lib/feedback/history', () => ({
  toUserFeedbackView: (row: unknown) => row,
}));

vi.mock('$lib/container/state', () => ({
  curatedAppsBySurface: () => [],
}));

vi.mock('$lib/curation/schema', () => ({
  normalizeCategory: (c: unknown) => c,
}));

vi.mock('$lib/showcase-slugs', () => ({
  isFirstPartyShowcase: () => false,
}));

const { load } = await import('./+page.server');

const SAMPLE_DROP = {
  id: 'drp-aaaaaaaaaaaa',
  title: 'My share',
  privacy: 'shareable' as const,
  source: 'web' as const,
  state: 'live' as const,
  url: 'https://drops.shippie.app/drp-aaaaaaaaaaaa/index.html',
  entryPath: 'index.html',
  totalBytes: 2048,
  fileCount: 1,
  scanStatus: 'passed',
  expiresAt: '2099-01-01T00:00:00.000Z',
  createdAt: '2026-06-17T00:00:00.000Z',
  updatedAt: '2026-06-17T00:00:00.000Z',
  deletedAt: null,
  suspendedAt: null,
  versionCount: 1,
  latestVersion: 1,
  activeVersion: 1,
};

/**
 * Fake D1 for the collect-bindings query. `bindings` maps a drop id to its
 * collection id + response count; the query returns only those rows.
 */
function fakeBindingsDb(bindings: Record<string, { collectionId: string; responseCount: number }> = {}) {
  return {
    prepare(sql: string) {
      return {
        bind(...ids: unknown[]) {
          return {
            all: async () => {
              if (!sql.includes('d.collection_id IS NOT NULL')) return { results: [] };
              const results = (ids as string[])
                .filter((id) => bindings[id])
                .map((id) => ({
                  drop_id: id,
                  collection_id: bindings[id]!.collectionId,
                  response_count: bindings[id]!.responseCount,
                }));
              return { results };
            },
          };
        },
      };
    },
  };
}

function makeEvent(
  user: { id: string } | null,
  hasDb = true,
  bindings: Record<string, { collectionId: string; responseCount: number }> = {},
) {
  return {
    parent: async () => ({ user }),
    platform: hasDb
      ? { env: { DB: fakeBindingsDb(bindings), PUBLIC_ORIGIN: 'https://shippie.app' } }
      : undefined,
    url: new URL('https://shippie.app/you'),
    setHeaders: () => undefined,
  } as unknown as Parameters<typeof load>[0];
}

describe('/you load — Your drops', () => {
  beforeEach(() => {
    listUserDrops.mockReset();
  });

  it('returns the signed-in user drops in the compact YouDropRow shape', async () => {
    listUserDrops.mockResolvedValueOnce([SAMPLE_DROP]);
    const result = (await load(makeEvent({ id: 'user-1' }))) as { drops: unknown[] };

    expect(result.drops).toHaveLength(1);
    expect(result.drops[0]).toEqual({
      id: SAMPLE_DROP.id,
      title: SAMPLE_DROP.title,
      privacy: SAMPLE_DROP.privacy,
      state: SAMPLE_DROP.state,
      url: SAMPLE_DROP.url,
      totalBytes: SAMPLE_DROP.totalBytes,
      fileCount: SAMPLE_DROP.fileCount,
      expiresAt: SAMPLE_DROP.expiresAt,
      updatedAt: SAMPLE_DROP.updatedAt,
      collecting: false,
      collectionId: null,
      responseCount: 0,
      versionCount: SAMPLE_DROP.versionCount,
      latestVersion: SAMPLE_DROP.latestVersion,
      activeVersion: SAMPLE_DROP.activeVersion,
    });
    // Strips internal-only fields — metadata only, no delete-token leak.
    expect(result.drops[0]).not.toHaveProperty('scanStatus');
    expect(result.drops[0]).not.toHaveProperty('deletedAt');
  });

  it('reports the responseCount + collectionId for a collecting drop', async () => {
    listUserDrops.mockResolvedValueOnce([SAMPLE_DROP]);
    const result = (await load(
      makeEvent({ id: 'user-1' }, true, {
        [SAMPLE_DROP.id]: { collectionId: 'col-aaaaaaaaaaaa', responseCount: 3 },
      }),
    )) as { drops: Array<{ collecting: boolean; collectionId: string | null; responseCount: number }> };
    expect(result.drops[0].collecting).toBe(true);
    expect(result.drops[0].collectionId).toBe('col-aaaaaaaaaaaa');
    expect(result.drops[0].responseCount).toBe(3);
  });

  it('marks a non-collecting drop with collecting:false and zero responses', async () => {
    listUserDrops.mockResolvedValueOnce([SAMPLE_DROP]);
    const result = (await load(makeEvent({ id: 'user-1' }))) as {
      drops: Array<{ collecting: boolean; responseCount: number }>;
    };
    expect(result.drops[0].collecting).toBe(false);
    expect(result.drops[0].responseCount).toBe(0);
  });

  it('is owner-scoped: listUserDrops is called with the parent user id only', async () => {
    listUserDrops.mockResolvedValueOnce([SAMPLE_DROP]);
    await load(makeEvent({ id: 'user-1' }));

    expect(listUserDrops).toHaveBeenCalledTimes(1);
    expect(listUserDrops).toHaveBeenCalledWith(
      expect.objectContaining({ ownerUserId: 'user-1' }),
    );
    // No call ever asks for another user's drops.
    expect(listUserDrops).not.toHaveBeenCalledWith(
      expect.objectContaining({ ownerUserId: 'user-2' }),
    );
  });

  it('returns no drops for a signed-out visitor (does not query)', async () => {
    const result = (await load(makeEvent(null))) as { drops: unknown[] };
    expect(result.drops).toEqual([]);
    expect(listUserDrops).not.toHaveBeenCalled();
  });

  it('returns empty drops when the platform DB is unavailable', async () => {
    const result = (await load(makeEvent({ id: 'user-1' }, false))) as { drops: unknown[] };
    expect(result.drops).toEqual([]);
    expect(listUserDrops).not.toHaveBeenCalled();
  });
});
