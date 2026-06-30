import { describe, expect, it } from 'vitest';
import { createArtefact, fillTemplate, templateCollects, type ArtefactTemplate } from './create-artefact';

/**
 * Fake D1 covering the SQL createArtefact's collaborators issue:
 *   - createCollection: INSERT INTO collections
 *   - createDrop:       COUNT(*) rate-limit reads + batch() inserts
 *   - createArtefact:   UPDATE drops SET collection_id (the link we assert)
 * Records every executed statement so tests can assert against them.
 */
function fakeDb() {
  const statements: { sql: string; args: unknown[] }[] = [];
  const batched: string[] = [];

  const db = {
    prepare(sqlText: string) {
      const sql = sqlText.replace(/\s+/g, ' ').trim();
      return {
        __sql: sql,
        bind(...args: unknown[]) {
          return {
            __sql: sql,
            __args: args,
            async first<T = unknown>(): Promise<T | null> {
              // Drop rate-limit COUNT reads — always under the limit.
              if (sql.includes('COUNT(*) AS c')) return { c: 0 } as unknown as T;
              return null;
            },
            async run() {
              statements.push({ sql, args });
              return { success: true };
            },
            async all() {
              return { results: [] };
            },
          };
        },
        async first<T = unknown>(): Promise<T | null> {
          if (sql.includes('COUNT(*) AS c')) return { c: 0 } as unknown as T;
          return null;
        },
        async run() {
          statements.push({ sql, args: [] });
          return { success: true };
        },
      };
    },
    async batch(stmts: Array<{ __sql: string; __args?: unknown[] }>) {
      batched.push(...stmts.map((s) => s.__sql));
      for (const s of stmts) statements.push({ sql: s.__sql, args: s.__args ?? [] });
      return [];
    },
  };

  return { db: db as unknown as Parameters<typeof createArtefact>[0]['db'], statements, batched };
}

function fakeR2() {
  const puts: string[] = [];
  const r2 = {
    async put(key: string) {
      puts.push(key);
      return null;
    },
  };
  return { r2: r2 as unknown as Parameters<typeof createArtefact>[0]['r2'], puts };
}

function fakeKv() {
  return { put: async () => undefined, delete: async () => undefined } as unknown as Parameters<
    typeof createArtefact
  >[0]['kv'];
}

const RSVP_TEMPLATE: ArtefactTemplate = {
  slug: 'wedding-rsvp',
  kind: 'rsvp',
  state: 'published',
  fields: [{ name: 'title' }, { name: 'date' }],
  html: '<h1>{{TITLE}}</h1><p>{{DATE}}</p><span data-collection="{{COLLECTION_ID}}"></span>',
};

const STATIC_TEMPLATE: ArtefactTemplate = {
  slug: 'announce',
  kind: 'card',
  state: 'published',
  fields: [{ name: 'headline' }],
  html: '<h1>{{HEADLINE}}</h1>',
};

describe('fillTemplate', () => {
  it('replaces tokens, HTML-escapes values, and clears unknowns', () => {
    const out = fillTemplate('<p>{{NAME}} & {{MISSING}}</p>', { NAME: '<b>"Jo"</b>' });
    expect(out).toBe('<p>&lt;b&gt;&quot;Jo&quot;&lt;/b&gt; & </p>');
  });
});

describe('templateCollects', () => {
  it('is true for collecting kinds', () => {
    expect(templateCollects(RSVP_TEMPLATE)).toBe(true);
  });
  it('is true when the html embeds {{COLLECTION_ID}}', () => {
    expect(templateCollects({ ...STATIC_TEMPLATE, html: 'x {{COLLECTION_ID}}' })).toBe(true);
  });
  it('is false for a plain card', () => {
    expect(templateCollects(STATIC_TEMPLATE)).toBe(false);
  });
});

describe('createArtefact', () => {
  it('mints a collection, fills tokens, deploys a drop, links it, and returns links', async () => {
    const { db, statements } = fakeDb();
    const { r2, puts } = fakeR2();

    const result = await createArtefact({
      db,
      r2,
      kv: fakeKv(),
      ownerUserId: 'owner-1',
      templateSlug: 'wedding-rsvp',
      fields: { title: 'Our Day', date: '2027-01-01' },
      readers: [{ name: 'host', publicKey: 'PUBKEY-HOST' }],
      ttlHours: 24 * 30,
      publicOrigin: 'https://shippie.app',
      getTemplate: async () => RSVP_TEMPLATE,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Collection minted.
    expect(statements.some((s) => s.sql.startsWith('INSERT INTO collections'))).toBe(true);
    expect(result.collectionId).toMatch(/^col-[0-9a-f]{12}$/);

    // Drop deployed (single index.html written to R2).
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatch(/\/index\.html$/);
    expect(result.dropId).toMatch(/^drp-/);
    expect(result.inviteUrl).toContain('drops.shippie.app');

    // collection_id linked via a raw UPDATE drops.
    const link = statements.find((s) => s.sql.startsWith('UPDATE drops SET collection_id'));
    expect(link).toBeTruthy();
    expect(link?.args).toEqual([result.collectionId, result.dropId]);

    // Reader fingerprint surfaced; host dashboard carries the read token fragment.
    expect(result.readerLinks).toHaveLength(1);
    expect(result.readerLinks[0]).toEqual({ name: 'host', fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/) });
    expect(result.keyFingerprint).toBe(result.readerLinks[0].fingerprint);
    expect(result.hostDashboardUrl).toContain(`#collection=${result.collectionId}&read=`);
  });

  it('does not mint a collection for a static card', async () => {
    const { db, statements } = fakeDb();
    const { r2 } = fakeR2();

    const result = await createArtefact({
      db,
      r2,
      ownerUserId: 'owner-1',
      templateSlug: 'announce',
      fields: { headline: 'Hello' },
      publicOrigin: 'https://shippie.app',
      getTemplate: async () => STATIC_TEMPLATE,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.collectionId).toBeNull();
    expect(statements.some((s) => s.sql.startsWith('INSERT INTO collections'))).toBe(false);
    expect(statements.some((s) => s.sql.startsWith('UPDATE drops SET collection_id'))).toBe(false);
    // No collection -> host dashboard is just the invite URL.
    expect(result.hostDashboardUrl).toBe(result.inviteUrl);
  });

  it('404s on a missing template', async () => {
    const { db } = fakeDb();
    const { r2 } = fakeR2();
    const result = await createArtefact({
      db,
      r2,
      ownerUserId: 'o',
      templateSlug: 'nope',
      fields: {},
      publicOrigin: 'https://shippie.app',
      getTemplate: async () => null,
    });
    expect(result).toMatchObject({ ok: false, status: 404, error: 'template_not_found' });
  });

  it('409s on an unpublished template', async () => {
    const { db } = fakeDb();
    const { r2 } = fakeR2();
    const result = await createArtefact({
      db,
      r2,
      ownerUserId: 'o',
      templateSlug: 'draft',
      fields: {},
      publicOrigin: 'https://shippie.app',
      getTemplate: async () => ({ ...STATIC_TEMPLATE, state: 'draft' }),
    });
    expect(result).toMatchObject({ ok: false, status: 409, error: 'template_not_published' });
  });
});
