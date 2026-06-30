import { describe, expect, it } from 'vitest';
import { actions, load, type AdminCardsData } from './+page.server';

interface StoredTemplate {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  kind: string;
  html: string;
  fields_json: string;
  version: number;
  state: string;
  created_at: string | null;
  updated_at: string | null;
}

/** Minimal D1 fake covering the templates-service queries the route reaches. */
function fakeDb(seed: Partial<StoredTemplate>[] = []) {
  const rows = new Map<string, StoredTemplate>();
  for (const s of seed) {
    const slug = s.slug!;
    rows.set(slug, {
      id: s.id ?? `tpl-${slug}`,
      slug,
      name: s.name ?? slug,
      category: s.category ?? null,
      kind: s.kind ?? 'card',
      html: s.html ?? '<main></main>',
      fields_json: s.fields_json ?? '[]',
      version: s.version ?? 1,
      state: s.state ?? 'draft',
      created_at: s.created_at ?? '2026-06-17T00:00:00.000Z',
      updated_at: s.updated_at ?? '2026-06-17T00:00:00.000Z',
    });
  }
  return {
    rows,
    prepare(sql: string) {
      const stmt = {
        _args: [] as unknown[],
        bind(...args: unknown[]) {
          stmt._args = args;
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('SELECT id FROM artefact_templates WHERE slug')) {
            const row = rows.get(stmt._args[0] as string);
            return (row ? { id: row.id } : null) as T | null;
          }
          if (sql.includes('FROM artefact_templates WHERE slug')) {
            return (rows.get(stmt._args[0] as string) ?? null) as T | null;
          }
          return null;
        },
        async all<T>(): Promise<{ results: T[] }> {
          return { results: [...rows.values()] as T[] };
        },
        async run() {
          if (sql.startsWith('DELETE FROM artefact_templates')) {
            rows.delete(stmt._args[0] as string);
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

function adminEvent(db: ReturnType<typeof fakeDb>, form?: Record<string, string>) {
  const body = new URLSearchParams(form ?? {});
  return {
    locals: { user: { id: 'admin-1', email: 'a@b.c', username: 'admin', displayName: 'Admin', isAdmin: true } },
    url: new URL('https://shippie.app/admin/cards'),
    platform: { env: { DB: db } },
    request: new Request('https://shippie.app/admin/cards', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }),
  } as never;
}

function nonAdminEvent(db: ReturnType<typeof fakeDb>) {
  return {
    locals: { user: { id: 'u-1', email: 'u@b.c', username: 'u', displayName: 'U', isAdmin: false } },
    url: new URL('https://shippie.app/admin/cards'),
    platform: { env: { DB: db } },
    request: new Request('https://shippie.app/admin/cards'),
  } as never;
}

describe('admin/cards load', () => {
  it('returns templates grouped by category and counts by state', async () => {
    const db = fakeDb([
      { slug: 'a', name: 'A', category: 'cards', state: 'published' },
      { slug: 'b', name: 'B', category: 'cards', state: 'draft' },
      { slug: 'c', name: 'C', category: 'invites', state: 'draft' },
    ]);
    const data = (await load(adminEvent(db))) as AdminCardsData;
    expect(data.templates).toHaveLength(3);
    expect(data.byCategory.map((g) => g.category)).toEqual(['cards', 'invites']);
    expect(data.byState).toMatchObject({ published: 1, draft: 2 });
  });

  it('blocks a non-admin (mirrors admin/drops: error 404)', async () => {
    const db = fakeDb();
    await expect(load(nonAdminEvent(db))).rejects.toMatchObject({ status: 404 });
  });
});

describe('admin/cards actions', () => {
  it('create rejects an unsafe template html with a fail status', async () => {
    const db = fakeDb();
    const res = await actions.create(
      adminEvent(db, {
        slug: 'leaky',
        name: 'Leaky',
        html: '<script>const k = "AKIAIOSFODNN7EXAMPLE";</script>',
      }),
    );
    expect((res as { status: number }).status).toBe(422);
  });

  it('delete 400s a missing slug', async () => {
    const db = fakeDb();
    const res = await actions.delete(adminEvent(db, {}));
    expect((res as { status: number }).status).toBe(400);
  });

  it('non-admin create is blocked with 404', async () => {
    const db = fakeDb();
    await expect(actions.create(nonAdminEvent(db))).rejects.toMatchObject({ status: 404 });
  });
});
