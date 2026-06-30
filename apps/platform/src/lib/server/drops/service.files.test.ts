import { describe, expect, it } from 'vitest';
import { createDrop } from './service';

const enc = new TextEncoder();

/** Fake D1+R2 where the drop count is always under-limit, so we exercise the
 *  file-acceptance + entry logic (not the rate limiter). Mirrors the fakes in
 *  service.test.ts. */
function fakes(dayCount = 0) {
  const inserted: string[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind() {
          return {
            first: async () => (sql.includes('COUNT(*) AS c') ? { c: dayCount } : null),
            run: async () => {
              inserted.push(sql);
              return {};
            },
          };
        },
      };
    },
    batch: async (stmts: Array<{ __sql?: string }>) => {
      inserted.push(...stmts.map((s) => s.__sql ?? 'batch'));
      return [];
    },
  } as never;
  const r2 = { put: async () => null } as never;
  return { db, r2 };
}

function create(files: Array<{ path: string; bytes: Uint8Array }>) {
  const { db, r2 } = fakes();
  return createDrop({ db, r2, files, ownerUserId: 'user_1', publicOrigin: 'https://shippie.app' });
}

describe('Drop file acceptance (drop almost anything)', () => {
  it('accepts a single PNG (the lone file becomes the page)', async () => {
    const res = await create([{ path: 'photo.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }]);
    expect(res.ok).toBe(true);
  });

  it('accepts a single PDF', async () => {
    const res = await create([{ path: 'menu.pdf', bytes: enc.encode('%PDF-1.4 ...') }]);
    expect(res.ok).toBe(true);
  });

  it('accepts a single HTML file that is NOT named index', async () => {
    const res = await create([{ path: 'poster.html', bytes: enc.encode('<!doctype html><h1>Hi</h1>') }]);
    expect(res.ok).toBe(true);
  });

  it('accepts a single plain-text / markdown file', async () => {
    const res = await create([{ path: 'notes.md', bytes: enc.encode('# Hello') }]);
    expect(res.ok).toBe(true);
  });

  it('rejects an executable with a friendly, non-technical message', async () => {
    const res = await create([{ path: 'setup.exe', bytes: new Uint8Array([0x4d, 0x5a]) }]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.reason).toMatch(/can't host \.exe/i);
      expect(res.reason).not.toMatch(/index\.html/i);
    }
  });

  it('gives a friendly message when no files are provided', async () => {
    const res = await create([]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/add at least one file/i);
  });

  it('no longer demands an index.html/index.svg entry', async () => {
    const res = await create([
      { path: 'style.css', bytes: enc.encode('body{}') },
      { path: 'page.html', bytes: enc.encode('<!doctype html><h1>Hi</h1>') },
    ]);
    expect(res.ok).toBe(true);
  });
});
