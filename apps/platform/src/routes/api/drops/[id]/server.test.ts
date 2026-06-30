import { describe, expect, it } from 'vitest';
import { DELETE } from './+server';

const ID = 'drp-abc123def456';

function fakeDb(opts: { deleteTokenHash?: string | null; throwOnPrepare?: boolean } = {}) {
  const row = {
    id: ID,
    owner_user_id: null,
    delete_token_hash: opts.deleteTokenHash ?? null,
    state: 'live',
    collection_id: null,
    deleted_at: null as string | null,
    updated_at: '2026-06-23T00:00:00.000Z',
  };
  return {
    row,
    prepare(sql: string) {
      if (opts.throwOnPrepare) throw new Error('db unavailable');
      const statement = {
        _args: [] as unknown[],
        bind(...args: unknown[]) {
          statement._args = args;
          return statement;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('SELECT id, owner_user_id, delete_token_hash, state, collection_id FROM drops')) {
            return { ...row } as T;
          }
          return null;
        },
        async run() {
          if (sql.includes("UPDATE drops SET state = 'deleted'")) {
            row.state = 'deleted';
            row.deleted_at = String(statement._args[0]);
            row.updated_at = String(statement._args[1]);
          }
          return { success: true };
        },
        async all<T>() {
          if (sql.includes('FROM drop_versions')) {
            return { results: [{ storage_prefix: `drops/${ID}/v1` }] } as { results: T[] };
          }
          return { results: [] as T[] };
        },
      };
      return statement;
    },
  };
}

function fakeR2() {
  const deleted: string[] = [];
  return {
    deleted,
    bucket: {
      async list({ prefix }: { prefix: string }) {
        return {
          objects: [{ key: `${prefix}/index.html` }],
          truncated: false,
          cursor: undefined,
        };
      },
      async delete(keys: string | string[]) {
        deleted.push(...(Array.isArray(keys) ? keys : [keys]));
      },
    },
  };
}

async function sha256HexTest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function eventFor(db: ReturnType<typeof fakeDb>, token?: string, r2 = fakeR2()) {
  const tasks: Promise<unknown>[] = [];
  return {
    tasks,
    r2,
    event: {
      params: { id: ID },
      request: new Request(`https://shippie.app/api/drops/${ID}`, {
        method: 'DELETE',
        headers: token ? { 'x-shippie-drop-delete-token': token } : {},
      }),
      platform: {
        env: {
          DB: db,
          APPS: r2.bucket,
          CACHE: { delete: async () => {} },
        },
        ctx: {
          waitUntil: (promise: Promise<unknown>) => tasks.push(promise),
        },
      },
    } as unknown as Parameters<typeof DELETE>[0],
  };
}

describe('DELETE /api/drops/[id]', () => {
  it('marks the Drop deleted and schedules object cleanup in the background', async () => {
    const token = 'shpd_anon_tok';
    const db = fakeDb({ deleteTokenHash: await sha256HexTest(token) });
    const ctx = eventFor(db, token);

    const res = await DELETE(ctx.event);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, status: 'deleted' });
    expect(db.row.state).toBe('deleted');
    expect(ctx.tasks.length).toBe(1);
    await Promise.all(ctx.tasks);
    expect(ctx.r2.deleted).toContain(`drops/${ID}/v1/index.html`);
  });

  it('returns JSON when an unexpected delete failure happens', async () => {
    const db = fakeDb({ throwOnPrepare: true });
    const ctx = eventFor(db);

    const res = await DELETE(ctx.event);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'delete_failed',
      reason: 'Delete did not finish. Try again in a moment.',
    });
  });
});
