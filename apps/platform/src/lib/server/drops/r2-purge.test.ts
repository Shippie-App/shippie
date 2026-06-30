import { describe, it, expect } from 'vitest';
import { purgeDropObjects } from './r2-purge';

function fakeR2(initial: string[]) {
  const keys = new Set(initial);
  return {
    store: keys,
    list: async ({ prefix }: { prefix: string }) => ({
      objects: [...keys].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
      cursor: undefined,
    }),
    delete: async (k: string | string[]) => {
      for (const key of Array.isArray(k) ? k : [k]) keys.delete(key);
    },
  };
}

function fakeDb(prefixes: string[]) {
  return {
    prepare: () => ({
      bind: () => ({
        all: async () => ({ results: prefixes.map((storage_prefix) => ({ storage_prefix })) }),
      }),
    }),
  } as unknown as import('@cloudflare/workers-types').D1Database;
}

describe('purgeDropObjects', () => {
  it('deletes every R2 object under each version storage prefix', async () => {
    const r2 = fakeR2(['drops/drp-a/v1/index.html', 'drops/drp-a/v1/style.css', 'drops/other/x']);
    const db = fakeDb(['drops/drp-a/v1']);
    const deleted = await purgeDropObjects({ r2: r2 as any, db, dropId: 'drp-a' });
    expect(deleted).toBe(2);
    expect([...r2.store]).toEqual(['drops/other/x']);
  });

  it('is a no-op when the drop has no versions', async () => {
    const r2 = fakeR2(['drops/other/x']);
    const deleted = await purgeDropObjects({ r2: r2 as any, db: fakeDb([]), dropId: 'drp-missing' });
    expect(deleted).toBe(0);
  });
});
