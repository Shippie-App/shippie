import { beforeEach, describe, expect, test, vi } from 'vitest';
import { POST } from './+server';

const mocks = vi.hoisted(() => ({
  deployStatic: vi.fn(),
  ensureTrialMakerSeeded: vi.fn(async () => {}),
  loadReservedSlugs: vi.fn(async () => new Set<string>()),
  dbState: {
    updates: [] as Record<string, unknown>[],
    recentCount: 0,
  },
}));

vi.mock('$server/deploy/pipeline', () => ({
  deployStatic: mocks.deployStatic,
}));

vi.mock('$server/deploy/reserved-slugs', () => ({
  loadReservedSlugs: mocks.loadReservedSlugs,
}));

vi.mock('$server/deploy/trial-maker', () => ({
  TRIAL_MAKER_ID: '00000000-0000-4000-8000-trialmakerid01',
  ensureTrialMakerSeeded: mocks.ensureTrialMakerSeeded,
}));

vi.mock('$server/db/client', () => ({
  schema: {
    apps: {
      trialIpHash: 'apps.trialIpHash',
      createdAt: 'apps.createdAt',
      id: 'apps.id',
    },
  },
  getDrizzleClient: () => ({
    select() {
      return {
        from() {
          return this;
        },
        where() {
          return Promise.resolve([{ c: mocks.dbState.recentCount }]);
        },
      };
    },
    update() {
      return {
        set(values: Record<string, unknown>) {
          mocks.dbState.updates.push(values);
          return {
            where() {
              return Promise.resolve();
            },
          };
        },
      };
    },
  }),
}));

vi.mock('drizzle-orm', () => ({
  and: () => ({}),
  count: () => ({}),
  eq: () => ({}),
  gte: () => ({}),
}));

function eventFor(
  file = new File(['hello'], 'app.zip', { type: 'application/zip' }),
  fields: Record<string, string> = {},
  headers: Record<string, string> = { 'x-forwarded-for': '203.0.113.10' },
) {
  const form = new FormData();
  form.set('zip', file);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return {
    request: new Request('https://shippie.app/api/deploy/trial', {
      method: 'POST',
      headers,
      body: form,
    }),
    platform: {
      env: {
        DB: {},
        APPS: {},
        CACHE: {},
        PUBLIC_ORIGIN: 'https://shippie.app',
        AUTH_SECRET: 'test-secret',
      },
    },
  } as unknown as Parameters<typeof POST>[0];
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('POST /api/deploy/trial', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dbState.updates = [];
    mocks.dbState.recentCount = 0;
  });

  test('deploys anonymously and returns a claim URL that preserves return_to', async () => {
    mocks.deployStatic.mockResolvedValueOnce({
      success: true,
      appId: 'app-1',
      deployId: 'deploy-1',
      liveUrl: 'https://trial-abcd1234.shippie.app',
      files: 2,
      totalBytes: 128,
      version: 1,
      preflight: { warnings: [], durationMs: 10 },
    });

    const response = await POST(eventFor());
    expect(response.status).toBe(200);
    const body = (await response.json()) as { slug: string; claim_url: string };

    expect(body.slug).toMatch(/^trial-[a-f0-9]{32}$/); // 16 random bytes = 128-bit slug
    expect(body.claim_url).toContain('/auth/login?return_to=');
    const claimLogin = new URL(body.claim_url, 'https://shippie.app');
    const returnTo = claimLogin.searchParams.get('return_to');
    expect(returnTo).toContain(`/maker?claim_trial=${body.slug}`);
    expect(returnTo).toContain('claim_receipt=');
    expect(mocks.deployStatic).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: body.slug,
        makerId: '00000000-0000-4000-8000-trialmakerid01',
      }),
    );
    expect(mocks.dbState.updates[0]).toMatchObject({
      isTrial: true,
      visibilityScope: 'unlisted',
    });
  });

  test('rejects self-remix parity when a trial request includes a source slug', async () => {
    const response = await POST(eventFor(
      new File(['hello'], 'app.zip', { type: 'application/zip' }),
      { slug: 'recipe-saver', remix_from: 'recipe-saver' },
    ));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'self_remix_not_allowed',
    });
    expect(mocks.deployStatic).not.toHaveBeenCalled();
  });

  test('uses Cloudflare connecting IP ahead of forwarded headers for trial limits', async () => {
    mocks.deployStatic.mockResolvedValueOnce({
      success: true,
      appId: 'app-1',
      deployId: 'deploy-1',
      liveUrl: 'https://trial-abcd1234.shippie.app',
      files: 2,
      totalBytes: 128,
      version: 1,
      preflight: { warnings: [], durationMs: 10 },
    });

    const response = await POST(eventFor(
      new File(['hello'], 'app.zip', { type: 'application/zip' }),
      {},
      {
        'cf-connecting-ip': '198.51.100.77',
        'x-forwarded-for': '203.0.113.250',
      },
    ));

    expect(response.status).toBe(200);
    expect(mocks.dbState.updates[0]).toMatchObject({
      trialIpHash: await sha256Hex('198.51.100.77'),
    });
  });
});
