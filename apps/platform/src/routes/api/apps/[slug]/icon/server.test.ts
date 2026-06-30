import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveRequestUserId: vi.fn<() => Promise<{ userId: string } | null>>(
    async () => ({ userId: 'maker-1' }),
  ),
}));

vi.mock('$server/auth/resolve-user', () => ({
  resolveRequestUserId: mocks.resolveRequestUserId,
}));

vi.mock('$server/db/client', () => ({
  getDrizzleClient: () => fakeDb(),
  schema: {
    apps: { id: '_app_id', slug: '_app_slug', makerId: '_maker', iconUrl: '_icon_url' },
    appLineage: { appId: '_lineage_app', parentAppId: '_lineage_parent' },
  },
}));

const { POST } = await import('./+server');

interface AppRow {
  id: string;
  makerId: string;
}

const dbState: {
  app: AppRow | null;
  hasLineage: boolean;
  updates: Array<Record<string, unknown>>;
} = { app: null, hasLineage: false, updates: [] };

function resetDbState(app: AppRow | null = null, hasLineage = false) {
  dbState.app = app;
  dbState.hasLineage = hasLineage;
  dbState.updates = [];
  mocks.resolveRequestUserId.mockReset();
  mocks.resolveRequestUserId.mockResolvedValue({ userId: 'maker-1' });
}

function fakeDb() {
  return {
    select() {
      let table: string | null = null;
      const chain = {
        from(t: { id?: string; appId?: string }) {
          // Detect which table is being queried by inspecting schema field names
          table = t?.appId !== undefined ? 'lineage' : 'apps';
          return chain;
        },
        where() {
          return chain;
        },
        limit() {
          if (table === 'lineage') {
            return Promise.resolve(dbState.hasLineage ? [{ parentAppId: 'parent-1' }] : []);
          }
          return Promise.resolve(dbState.app ? [{ ...dbState.app }] : []);
        },
      };
      return chain;
    },
    update() {
      return {
        set(values: Record<string, unknown>) {
          return {
            where() {
              dbState.updates.push(values);
              return Promise.resolve();
            },
          };
        },
      };
    },
  };
}

function makeR2(stored: Map<string, { bytes: ArrayBuffer; contentType: string }> = new Map()) {
  return {
    put: vi.fn(async (key: string, bytes: ArrayBuffer, opts: { httpMetadata?: { contentType?: string } }) => {
      stored.set(key, { bytes, contentType: opts?.httpMetadata?.contentType ?? '' });
    }),
    stored,
  };
}

function eventForUpload(file: File, r2 = makeR2()) {
  const form = new FormData();
  form.set('file', file);
  return {
    request: new Request('https://shippie.app/api/apps/my-app/icon', {
      method: 'POST',
      body: form,
    }),
    params: { slug: 'my-app' },
    platform: { env: { DB: {}, APPS: r2 } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/apps/[slug]/icon', () => {
  beforeEach(() => {
    resetDbState({ id: 'app-1', makerId: 'maker-1' });
  });

  test('accepts PNG upload and returns a same-origin platform icon URL', async () => {
    const file = new File([new Uint8Array(100)], 'icon.png', { type: 'image/png' });
    const r2 = makeR2();

    const res = await POST(eventForUpload(file, r2));

    expect(res.status).toBe(200);
    const body = await res.json() as { iconUrl: string };
    expect(body.iconUrl).toBe('/__shippie/app-icons/app-1/icon.png');
    expect(r2.put).toHaveBeenCalledOnce();
    expect(r2.put).toHaveBeenCalledWith(
      'app-icons/app-1/icon.png',
      expect.any(ArrayBuffer),
      expect.objectContaining({
        httpMetadata: expect.objectContaining({ contentType: 'image/png' }),
      }),
    );
  });

  test('accepts JPEG upload', async () => {
    const file = new File([new Uint8Array(100)], 'icon.jpg', { type: 'image/jpeg' });
    const res = await POST(eventForUpload(file));
    expect(res.status).toBe(200);
  });

  test('accepts WebP upload', async () => {
    const file = new File([new Uint8Array(100)], 'icon.webp', { type: 'image/webp' });
    const res = await POST(eventForUpload(file));
    expect(res.status).toBe(200);
  });

  test('rejects SVG upload with 400 invalid_type', async () => {
    const file = new File(['<svg><script>alert(1)</script></svg>'], 'icon.svg', {
      type: 'image/svg+xml',
    });
    const r2 = makeR2();

    const res = await POST(eventForUpload(file, r2));

    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toBe('invalid_type');
    expect(r2.put).not.toHaveBeenCalled();
  });

  test('rejects files exceeding 1 MiB', async () => {
    const big = new Uint8Array(1048577);
    const file = new File([big], 'big.png', { type: 'image/png' });
    const res = await POST(eventForUpload(file));
    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toBe('too_large');
  });

  test('rejects upload for remixed apps', async () => {
    resetDbState({ id: 'app-1', makerId: 'maker-1' }, true /* hasLineage */);
    const file = new File([new Uint8Array(100)], 'icon.png', { type: 'image/png' });
    const res = await POST(eventForUpload(file));
    expect(res.status).toBe(403);
    const body = await res.json() as { error: string };
    expect(body.error).toBe('remix_identity_locked');
  });
});
