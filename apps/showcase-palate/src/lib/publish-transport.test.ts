import { describe, test, expect } from 'bun:test';
import {
  LocalRecipePublishTransport,
  ServerRecipePublishTransport,
  resolveRecipePublishTransport,
  seededDiscoverExamples,
  PUBLISHED_STORAGE_KEY,
  type KeyValueStorage,
} from './publish-transport.ts';
import { scorePublished, type PublishedRecipe } from './publish.ts';

// In-memory storage (mirrors store.test.ts) so we never depend on real localStorage.
class MemStorage implements KeyValueStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

function row(over: Partial<PublishedRecipe>): PublishedRecipe {
  return {
    id: 'x', sourceRecipeId: 'r', sourceVersionId: 'v', title: 't', servings: 2,
    ingredients: [], steps: [], tags: [], constraints: [],
    lineageSummary: { depth: 1, remixCount: 0 }, authorDisplayName: 'anonymous',
    ratingStats: { sum: 0, count: 0, avg: 0 }, cookCount: 0, importCount: 0, notes: [],
    createdAt: 0, updatedAt: 0, ...over,
  };
}

describe('LocalRecipePublishTransport', () => {
  test('publish then list round-trips through injected storage (honest local location)', async () => {
    const mem = new MemStorage();
    const t = new LocalRecipePublishTransport(mem);
    const result = await t.publish(row({ id: 'a', title: 'Dal' }));
    expect(result).toEqual({ ok: true, location: 'local' });

    const listed = await t.list('newest');
    expect(listed.map((r) => r.id)).toEqual(['a']);
    expect(listed[0]!.title).toBe('Dal');
    // It actually persisted under the versioned key.
    expect(mem.getItem(PUBLISHED_STORAGE_KEY)).toContain('Dal');
  });

  test('list applies the requested leaderboard sort', async () => {
    const mem = new MemStorage();
    const t = new LocalRecipePublishTransport(mem);
    await t.publish(row({ id: 'a', cookCount: 1, createdAt: 10 }));
    await t.publish(row({ id: 'b', cookCount: 9, createdAt: 20 }));
    await t.publish(row({ id: 'c', cookCount: 5, createdAt: 30 }));

    expect((await t.list('most-cooked')).map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect((await t.list('newest')).map((r) => r.id)).toEqual(['c', 'b', 'a']);
    // Matches the pure scorer over the same rows.
    const all = [row({ id: 'a', cookCount: 1, createdAt: 10 }), row({ id: 'b', cookCount: 9, createdAt: 20 }), row({ id: 'c', cookCount: 5, createdAt: 30 })];
    expect((await t.list('most-cooked')).map((r) => r.id)).toEqual(scorePublished(all, 'most-cooked').map((r) => r.id));
  });

  test('re-publishing the same id is idempotent (replace, not duplicate)', async () => {
    const mem = new MemStorage();
    const t = new LocalRecipePublishTransport(mem);
    await t.publish(row({ id: 'a', cookCount: 1 }));
    await t.publish(row({ id: 'a', cookCount: 7 }));
    const listed = await t.list('newest');
    expect(listed).toHaveLength(1);
    expect(listed[0]!.cookCount).toBe(7);
  });

  test('empty / missing store lists nothing instead of throwing', async () => {
    const t = new LocalRecipePublishTransport(new MemStorage());
    expect(await t.list('newest')).toEqual([]);
  });

  test('corrupt stored value degrades to empty (never throws)', async () => {
    const mem = new MemStorage();
    mem.setItem(PUBLISHED_STORAGE_KEY, 'not json{');
    const t = new LocalRecipePublishTransport(mem);
    expect(await t.list('newest')).toEqual([]);
  });
});

describe('ServerRecipePublishTransport (Wave 2 stub)', () => {
  test('publish reports pending (ok:false, server) without throwing', async () => {
    const t = new ServerRecipePublishTransport();
    expect(await t.publish(row({ id: 'a' }))).toEqual({ ok: false, location: 'server' });
  });
  test('list returns empty until the server path is wired', async () => {
    const t = new ServerRecipePublishTransport();
    expect(await t.list('newest')).toEqual([]);
  });
});

describe('resolveRecipePublishTransport', () => {
  test('returns the device-local transport for now', () => {
    expect(resolveRecipePublishTransport()).toBeInstanceOf(LocalRecipePublishTransport);
  });
});

describe('seededDiscoverExamples', () => {
  test('are safe: no source/rationale/private fields, only safe constraint kinds', () => {
    const examples = seededDiscoverExamples();
    expect(examples.length).toBeGreaterThan(0);
    const SAFE = new Set(['diet', 'time', 'equipment', 'servings', 'cuisine', 'leftovers', 'unit-system', 'mood']);
    for (const ex of examples) {
      for (const c of ex.constraints) expect(SAFE.has(c.kind)).toBe(true);
      const json = JSON.stringify(ex);
      expect(json).not.toContain('rationale');
      expect(json).not.toContain('http'); // no source URL
      expect(Object.prototype.hasOwnProperty.call(ex, 'source')).toBe(false);
      expect(ex.notes).toEqual([]);
    }
  });
});
