/**
 * Tests for POST /api/v1/deploy/callback — slug integrity guard.
 *
 * The handler must use the slug from the DB (app.slug loaded via deployRow.appId)
 * for all R2 prefix and KV writes, not the untrusted body.slug.
 * A mismatch between body.slug and app.slug must return 400.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

// Mock HMAC so we don't need real crypto keys in tests.
const mocks = vi.hoisted(() => ({
  verifySha256Signature: vi.fn(async () => true),
  writeAppMeta: vi.fn(async () => {}),
  writeActivePointer: vi.fn(async () => {}),
  writeCspHeader: vi.fn(async () => {}),
}));

vi.mock('$server/internal/hmac', () => ({
  verifySha256Signature: mocks.verifySha256Signature,
}));

vi.mock('$server/deploy/kv-write', () => ({
  writeAppMeta: mocks.writeAppMeta,
  writeActivePointer: mocks.writeActivePointer,
  writeCspHeader: mocks.writeCspHeader,
}));

vi.mock('$server/db/client', () => ({
  getDrizzleClient: () => fakeDb(),
  schema: {
    deploys: { id: '_deploy_id', status: '_status', appId: '_app_id' },
    apps: { id: '_apps_id', slug: '_apps_slug' },
    deployArtifacts: { name: 'deployArtifacts' },
    auditLog: { name: 'auditLog' },
  },
}));

const { POST } = await import('./+server');

// ---------------------------------------------------------------------------
// DB state
// ---------------------------------------------------------------------------

interface DeployRow {
  id: string;
  appId: string;
  version: number;
  status: string;
}

interface AppRow {
  id: string;
  slug: string;
  name: string;
  type: string;
  themeColor: string | null;
  backgroundColor: string | null;
  visibilityScope: string;
  firstPublishedAt: string | null;
  latestDeployId: string | null;
  activeDeployId: string | null;
}

const dbState: {
  deploy: DeployRow | null;
  app: AppRow | null;
  artifactInserts: Array<Record<string, unknown>>;
  auditInserts: Array<Record<string, unknown>>;
  deployUpdates: Array<Record<string, unknown>>;
  appUpdates: Array<Record<string, unknown>>;
} = {
  deploy: null,
  app: null,
  artifactInserts: [],
  auditInserts: [],
  deployUpdates: [],
  appUpdates: [],
};

function resetState(deploy: DeployRow | null = null, app: AppRow | null = null) {
  dbState.deploy = deploy;
  dbState.app = app;
  dbState.artifactInserts = [];
  dbState.auditInserts = [];
  dbState.deployUpdates = [];
  dbState.appUpdates = [];
  mocks.writeAppMeta.mockClear();
  mocks.writeActivePointer.mockClear();
  mocks.writeCspHeader.mockClear();
}

function fakeDb() {
  return {
    query: {
      deploys: {
        findFirst: vi.fn(async () => dbState.deploy ?? undefined),
      },
      apps: {
        findFirst: vi.fn(async () => dbState.app ?? undefined),
      },
    },
    insert(table?: { name?: string }) {
      return {
        values(values: Record<string, unknown>) {
          if (table?.name === 'auditLog') dbState.auditInserts.push(values);
          else dbState.artifactInserts.push(values);
          return Promise.resolve();
        },
      };
    },
    update() {
      return {
        set(values: Record<string, unknown>) {
          return {
            where() {
              if ('status' in values && (values.status === 'success' || values.status === 'failed')) {
                dbState.deployUpdates.push(values);
              } else if ('activeDeployId' in values) {
                dbState.appUpdates.push(values);
              }
              return Promise.resolve();
            },
          };
        },
      };
    },
  };
}

function fakeCache() {
  const store = new Map<string, string>();
  return {
    get: vi.fn((k: string) => Promise.resolve(store.get(k) ?? null)),
    put: vi.fn((k: string, v: string) => { store.set(k, v); return Promise.resolve(); }),
  };
}

function makeSuccessBody(overrides: Partial<{
  deploy_id: string;
  slug: string;
  version: number;
  files_count: number;
  total_bytes: number;
  r2_prefix: string;
  root_path: string;
}> = {}) {
  return JSON.stringify({
    deploy_id: 'deploy-abc',
    slug: 'my-app',
    status: 'success',
    version: 3,
    files_count: 10,
    total_bytes: 5000,
    r2_prefix: 'apps/my-app/v3',
    root_path: 'index.html',
    ...overrides,
  });
}

function eventFor(body: string, cache = fakeCache()) {
  return {
    request: new Request('https://shippie.app/api/v1/deploy/callback', {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/json',
        'x-shippie-signature': 'sha256=fakesig',
      },
    }),
    platform: {
      env: {
        DB: {},
        CACHE: cache,
        WORKER_PLATFORM_SECRET: 'test-secret',
      },
    },
  } as unknown as Parameters<typeof POST>[0];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/v1/deploy/callback — slug integrity', () => {
  beforeEach(() => {
    resetState(
      { id: 'deploy-abc', appId: 'app-1', version: 3, status: 'building' },
      {
        id: 'app-1',
        slug: 'my-app',
        name: 'My App',
        type: 'showcase',
        themeColor: null,
        backgroundColor: null,
        visibilityScope: 'public',
        firstPublishedAt: null,
        latestDeployId: 'deploy-abc',
        activeDeployId: null,
      },
    );
  });

  test('happy path: body.slug matches app.slug — writes succeed using app.slug', async () => {
    const body = makeSuccessBody({ slug: 'my-app', version: 3 });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, status: 'success' });

    // R2 prefix in the artifact insert must use the authoritative slug
    expect(dbState.artifactInserts[0]).toMatchObject({
      r2Prefix: 'apps/my-app/v3',
    });

    // KV writes must use app.slug, not body.slug
    expect(mocks.writeAppMeta).toHaveBeenCalledWith(
      cache,
      'my-app',
      expect.objectContaining({
        slug: 'my-app',
        deploy_finalizer_version: 'github-callback-v1',
        runtime_channel: 'stable',
      }),
    );
    expect(mocks.writeCspHeader).toHaveBeenCalledWith(
      cache,
      'my-app',
      expect.stringContaining("default-src 'self'"),
    );
    expect(mocks.writeActivePointer).toHaveBeenCalledWith(cache, 'my-app', 3);
    expect(dbState.auditInserts[0]).toMatchObject({
      action: 'deployed',
      targetType: 'app',
      targetId: 'app-1',
      metadata: expect.objectContaining({
        slug: 'my-app',
        sourceType: 'github',
        finalizer_version: 'github-callback-v1',
      }),
    });
  });

  test('rejects callback when body.slug differs from the deploy row app slug', async () => {
    // body claims slug='evil-slug' but the DB has slug='my-app'
    const body = makeSuccessBody({ slug: 'evil-slug', version: 3 });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(400);
    const json = await res.json() as { error: string };
    expect(json.error).toBe('slug_mismatch');

    // No KV or artifact writes should have happened
    expect(mocks.writeAppMeta).not.toHaveBeenCalled();
    expect(mocks.writeCspHeader).not.toHaveBeenCalled();
    expect(mocks.writeActivePointer).not.toHaveBeenCalled();
    expect(dbState.artifactInserts).toHaveLength(0);
  });

  test('rejects callback when body.version differs from the deploy row version', async () => {
    const body = makeSuccessBody({ slug: 'my-app', version: 99 });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'version_mismatch' });
    expect(mocks.writeAppMeta).not.toHaveBeenCalled();
    expect(mocks.writeCspHeader).not.toHaveBeenCalled();
    expect(mocks.writeActivePointer).not.toHaveBeenCalled();
    expect(dbState.artifactInserts).toHaveLength(0);
    expect(dbState.appUpdates).toHaveLength(0);
  });

  test('records but does not promote stale success callbacks', async () => {
    resetState(
      { id: 'deploy-abc', appId: 'app-1', version: 3, status: 'building' },
      {
        id: 'app-1',
        slug: 'my-app',
        name: 'My App',
        type: 'showcase',
        themeColor: null,
        backgroundColor: null,
        visibilityScope: 'public',
        firstPublishedAt: '2026-01-01T00:00:00.000Z',
        latestDeployId: 'deploy-newer',
        activeDeployId: 'deploy-old',
      },
    );
    const body = makeSuccessBody({ slug: 'my-app', version: 3 });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      status: 'success',
      promoted: false,
      stale: true,
    });
    expect(dbState.deployUpdates[0]).toMatchObject({ status: 'success' });
    expect(dbState.artifactInserts[0]).toMatchObject({ r2Prefix: 'apps/my-app/v3' });
    expect(dbState.appUpdates).toHaveLength(0);
    expect(mocks.writeAppMeta).not.toHaveBeenCalled();
    expect(mocks.writeCspHeader).not.toHaveBeenCalled();
    expect(mocks.writeActivePointer).not.toHaveBeenCalled();
  });

  test('accepts legacy signed success callbacks with inferred build evidence', async () => {
    const body = JSON.stringify({
      deploy_id: 'deploy-abc',
      slug: 'my-app',
      status: 'success',
      version: 3,
      files_count: 10,
      total_bytes: 5000,
    });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, status: 'success' });
    expect(dbState.artifactInserts[0]).toMatchObject({
      r2Prefix: 'apps/my-app/v3',
      manifest: expect.objectContaining({
        evidence_mode: 'legacy-inferred',
        root_path: 'index.html',
      }),
    });
    expect(mocks.writeActivePointer).toHaveBeenCalledWith(cache, 'my-app', 3);
  });

  test('rejects success callbacks whose R2 prefix does not match the authoritative slug/version', async () => {
    const body = makeSuccessBody({ r2_prefix: 'apps/evil/v3' });
    const cache = fakeCache();

    const res = await POST(eventFor(body, cache));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'invalid_build_evidence',
    });
    expect(dbState.artifactInserts).toHaveLength(0);
    expect(mocks.writeActivePointer).not.toHaveBeenCalled();
  });

  test('failure path still processes without slug mismatch check interference', async () => {
    const body = JSON.stringify({
      deploy_id: 'deploy-abc',
      slug: 'my-app',
      status: 'failed',
      error: 'build timed out',
    });

    const res = await POST(eventFor(body));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, status: 'failed' });
    expect(dbState.deployUpdates[0]).toMatchObject({ status: 'failed' });
  });
});
