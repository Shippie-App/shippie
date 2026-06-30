import { describe, expect, it } from 'vitest';
import {
  createDrop,
  createDropVersion,
  dropUrl,
  isolatedDropIdFromHost,
  isolatedDropIdFromPath,
  listUserDrops,
  loadDropState,
  rollbackDropVersion,
  serveDrop,
} from './service';

describe('Drop service', () => {
  it('routes production Drops to the isolated render origin', () => {
    expect(dropUrl('https://shippie.app', 'drp-abc123def456')).toBe(
      'https://drops.shippie.app/drp-abc123def456/',
    );
    expect(dropUrl('http://127.0.0.1:4190', 'drp-abc123def456')).toBe(
      'http://127.0.0.1:4190/d/drp-abc123def456/',
    );
    expect(isolatedDropIdFromHost('drp-abc123def456.drops.shippie.app')).toBe('drp-abc123def456');
    expect(isolatedDropIdFromPath('drops.shippie.app', '/drp-abc123def456/')).toBe('drp-abc123def456');
    expect(isolatedDropIdFromPath('127.0.0.1', '/d/drp-abc123def456/')).toBe('drp-abc123def456');
    expect(isolatedDropIdFromPath('shippie.app', '/d/drp-abc123def456/')).toBe('drp-abc123def456');
    expect(isolatedDropIdFromHost('shippie.app')).toBeNull();
  });

  it('marks expired Drops on the per-request state path', async () => {
    const updates: string[] = [];
    const db = fakeDb({
      id: 'drp-abc123def456',
      privacy: 'shareable',
      state: 'live',
      active_version_id: 'drp-abc123def456_v1',
      entry_path: 'index.html',
      expires_at: '2020-01-01T00:00:00.000Z',
      deleted_at: null,
      suspension_reason: null,
      storage_prefix: 'drops/drp-abc123def456/v1',
    }, updates);

    const state = await loadDropState({ db, id: 'drp-abc123def456' });

    expect(state.state).toBe('expired');
    expect(updates.some((sql) => sql.includes("UPDATE drops SET state = 'expired'"))).toBe(true);
  });

  it('serves expired Drops as 410 instead of 404', async () => {
    const db = fakeDb({
      id: 'drp-abc123def456',
      privacy: 'shareable',
      state: 'live',
      active_version_id: 'drp-abc123def456_v1',
      entry_path: 'index.html',
      expires_at: '2020-01-01T00:00:00.000Z',
      deleted_at: null,
      suspension_reason: null,
      storage_prefix: 'drops/drp-abc123def456/v1',
    });

    const response = await serveDrop({
      db,
      r2: fakeR2('<!doctype html><title>late</title>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });

    expect(response.status).toBe(410);
    expect(await response.text()).toContain('expired');
  });

  it('applies no-network CSP to sealed Drop HTML', async () => {
    const db = fakeDb({
      id: 'drp-abc123def456',
      privacy: 'sealed',
      state: 'live',
      active_version_id: 'drp-abc123def456_v1',
      entry_path: 'index.html',
      expires_at: '2099-01-01T00:00:00.000Z',
      deleted_at: null,
      suspension_reason: null,
      storage_prefix: 'drops/drp-abc123def456/v1',
    });

    const response = await serveDrop({
      db,
      r2: fakeR2('<!doctype html><html data-shippie-sealed-drop="v1"></html>'),
      id: 'drp-abc123def456',
      request: new Request('https://drp-abc123def456.drops.shippie.app/'),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  it('lists owner Drops with live URLs and version counts', async () => {
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              all: async () => ({
                results: [{
                  id: 'drp-abc123def456',
                  title: 'Poster',
                  privacy: 'shareable',
                  source: 'web',
                  state: 'live',
                  entry_path: 'index.svg',
                  total_bytes: 42,
                  file_count: 1,
                  scan_status: 'passed',
                  expires_at: '2099-01-01T00:00:00.000Z',
                  created_at: '2026-01-01T00:00:00.000Z',
                  updated_at: '2026-01-01T00:00:00.000Z',
                  deleted_at: null,
                  suspended_at: null,
                  version_count: 2,
                  latest_version: 2,
                  active_version: 1,
                }],
              }),
            };
          },
        };
      },
    } as any;

    const drops = await listUserDrops({
      db,
      ownerUserId: 'user_1',
      publicOrigin: 'https://shippie.app',
    });

    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({
      id: 'drp-abc123def456',
      url: 'https://drops.shippie.app/drp-abc123def456/',
      versionCount: 2,
      latestVersion: 2,
      activeVersion: 1,
      state: 'live',
    });
  });

  it('keeps anonymous rate limits separate from signed-in Drops on the same IP', async () => {
    const countSql: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              first: async () => {
                if (!sql.includes('COUNT(*) AS c')) return null;
                countSql.push(sql);
                return { c: sql.includes('owner_user_id IS NULL') ? 0 : 3 };
              },
            };
          },
        };
      },
      batch: async () => [],
    } as any;
    const r2 = { put: async () => null } as any;

    const result = await createDrop({
      db,
      r2,
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>ok</title>') }],
      ipHash: 'same-ip-as-agent',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    // Two rate-limit count queries now: live footprint + hourly burst.
    expect(countSql).toHaveLength(2);
    expect(countSql.every((sql) => sql.includes('owner_user_id IS NULL'))).toBe(true);
    expect(countSql.some((sql) => sql.includes("state = 'live'"))).toBe(true);
  });

  it('keeps a single HTML file in safe preview mode', async () => {
    const captured: { insertDropArgs?: unknown[]; insertVersionArgs?: unknown[] } = {};
    const db = captureCreateDb(captured);
    const result = await createDrop({
      db,
      r2: { put: async () => null } as any,
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>preview</title>') }],
      ipHash: 'preview-ip',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    expect(result.dropMode).toBe('preview');
    expect(result.entryKind).toBe('html');
    expect(captured.insertDropArgs).toContain('preview');
    expect(captured.insertDropArgs).toContain('html');
    expect(captured.insertVersionArgs).toContain('preview');
    expect(captured.insertVersionArgs).toContain('html');
  });

  it('classifies an index.html asset bundle as a Live Drop', async () => {
    const captured: { insertDropArgs?: unknown[]; insertVersionArgs?: unknown[] } = {};
    const db = captureCreateDb(captured);
    const result = await createDrop({
      db,
      r2: { put: async () => null } as any,
      files: [
        { path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><script src="./app.js"></script>') },
        { path: 'app.js', bytes: new TextEncoder().encode('window.started=true') },
      ],
      ipHash: 'live-ip',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    expect(result.dropMode).toBe('live');
    expect(result.entryKind).toBe('live-site');
    expect(captured.insertDropArgs).toContain('live');
    expect(captured.insertDropArgs).toContain('live-site');
    expect(captured.insertVersionArgs).toContain('live');
    expect(captured.insertVersionArgs).toContain('live-site');
  });

  it('rejects explicit live mode without an HTML entry', async () => {
    const result = await createDrop({
      db: captureCreateDb({}),
      r2: { put: async () => null } as any,
      files: [{ path: 'photo.png', bytes: new Uint8Array([1, 2, 3]) }],
      dropMode: 'live',
      ipHash: 'bad-live-ip',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid_drop_mode');
    expect(result.status).toBe(400);
  });

  it('publishes a new immutable version under the same Drop URL', async () => {
    const batchSql: string[] = [];
    const putKeys: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              __sql: sql,
              __args: args,
              first: async () => {
                if (sql.includes('SELECT id, privacy')) {
                  return {
                    id: 'drp-abc123def456',
                    privacy: 'shareable',
                    owner_user_id: 'user_1',
                    delete_token_hash: null,
                    state: 'live',
                    active_version_id: 'drp-abc123def456_v1',
                    ip_hash: null,
                  };
                }
                if (sql.includes('COUNT(*) AS c')) return { c: 0 };
                if (sql.includes('MAX(version_number)')) return { next_version: 2 };
                return null;
              },
              run: async () => ({}),
            };
          },
        };
      },
      batch: async (stmts: Array<{ __sql: string }>) => {
        batchSql.push(...stmts.map((stmt) => stmt.__sql));
        return [];
      },
    } as any;
    const r2 = {
      put: async (key: string) => {
        putKeys.push(key);
        return null;
      },
    } as any;

    const result = await createDropVersion({
      db,
      r2,
      id: 'drp-abc123def456',
      ownerUserId: 'user_1',
      publicOrigin: 'https://shippie.app',
      files: [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>v2</title>') }],
    });

    expect(result.ok).toBe(true);
    expect(result.id).toBe('drp-abc123def456');
    expect(result.version).toBe(2);
    expect(result.url).toBe('https://drops.shippie.app/drp-abc123def456/');
    expect(putKeys).toEqual(['drops/drp-abc123def456/v2/index.html']);
    expect(batchSql.some((sql) => sql.includes('INSERT INTO drop_versions'))).toBe(true);
    expect(batchSql.some((sql) => sql.includes('UPDATE drops'))).toBe(true);
  });

  it('rolls a Drop back to an older immutable version by moving the active pointer', async () => {
    const updates: Array<{ sql: string; args: unknown[] }> = [];
    let kvState: Record<string, unknown> | null = null;
    const db = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              first: async () => {
                if (sql.includes('FROM drops')) {
                  return {
                    id: 'drp-abc123def456',
                    privacy: 'shareable',
                    owner_user_id: 'user_1',
                    delete_token_hash: null,
                    state: 'live',
                    active_version_id: 'drp-abc123def456_v2',
                    ip_hash: null,
                    expires_at: '2099-01-01T00:00:00.000Z',
                    deleted_at: null,
                  };
                }
                if (sql.includes('FROM drop_versions')) {
                  return {
                    id: 'drp-abc123def456_v1',
                    version_number: 1,
                    storage_prefix: 'drops/drp-abc123def456/v1',
                    entry_path: 'index.html',
                    total_bytes: 120,
                    file_count: 1,
                    created_at: '2026-01-01T00:00:00.000Z',
                  };
                }
                return null;
              },
              run: async () => {
                updates.push({ sql, args });
                return {};
              },
            };
          },
        };
      },
    } as any;
    const kv = {
      put: async (_key: string, value: string) => {
        kvState = JSON.parse(value);
      },
    } as any;

    const result = await rollbackDropVersion({
      db,
      kv,
      id: 'drp-abc123def456',
      versionNumber: 1,
      ownerUserId: 'user_1',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(true);
    expect(result.version).toBe(1);
    expect(result.url).toBe('https://drops.shippie.app/drp-abc123def456/');
    expect(updates.some((update) => update.sql.includes('active_version_id = ?'))).toBe(true);
    expect(updates.at(-1)?.args).toContain('drp-abc123def456_v1');
    expect(kvState).toMatchObject({
      state: 'live',
      activeVersionId: 'drp-abc123def456_v1',
      storagePrefix: 'drops/drp-abc123def456/v1',
    });
  });

  it('does not rollback expired Drops into a new live state', async () => {
    const updates: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              first: async () => {
                if (sql.includes('FROM drops')) {
                  return {
                    id: 'drp-abc123def456',
                    privacy: 'shareable',
                    owner_user_id: 'user_1',
                    delete_token_hash: null,
                    state: 'live',
                    active_version_id: 'drp-abc123def456_v2',
                    ip_hash: null,
                    expires_at: '2020-01-01T00:00:00.000Z',
                    deleted_at: null,
                  };
                }
                return null;
              },
              run: async () => {
                updates.push(sql);
                return {};
              },
            };
          },
        };
      },
    } as any;

    const result = await rollbackDropVersion({
      db,
      id: 'drp-abc123def456',
      versionNumber: 1,
      ownerUserId: 'user_1',
      publicOrigin: 'https://shippie.app',
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(410);
    expect(updates.some((sql) => sql.includes("UPDATE drops SET state = 'expired'"))).toBe(true);
  });
});

function fakeDb(row: Record<string, unknown>, updates: string[] = []) {
  return {
    prepare(sql: string) {
      return {
        bind() {
          return {
            first: async () => (sql.startsWith('SELECT') ? row : null),
            run: async () => {
              updates.push(sql);
              return {};
            },
          };
        },
      };
    },
  } as any;
}

function fakeR2(html: string) {
  return {
    get: async () => ({
      body: new Response(html).body,
      httpMetadata: { contentType: 'text/html; charset=utf-8' },
    }),
  } as any;
}

function captureCreateDb(captured: { insertDropArgs?: unknown[]; insertVersionArgs?: unknown[] }) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          if (sql.includes('INSERT INTO drops')) captured.insertDropArgs = args;
          if (sql.includes('INSERT INTO drop_versions')) captured.insertVersionArgs = args;
          return {
            __sql: sql,
            __args: args,
            first: async () => (sql.includes('COUNT(*) AS c') ? { c: 0 } : null),
            run: async () => ({}),
          };
        },
      };
    },
    batch: async () => [],
  } as any;
}
