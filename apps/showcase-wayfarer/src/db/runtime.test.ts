import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import { resolveLocalDb, MemoryLocalDb } from './runtime.ts';

// Set up a happy-dom window so window.crypto etc. are available
const happyWindow = new Window();
beforeAll(() => {
  // @ts-ignore — intentional global shim for tests
  globalThis.window = happyWindow;
});

describe('resolveLocalDb', () => {
  it('returns MemoryLocalDb when no window.shippie', () => {
    const db = resolveLocalDb();
    expect(db).toBeInstanceOf(MemoryLocalDb);
  });

  it('returns same instance on second call (singleton)', () => {
    const a = resolveLocalDb();
    const b = resolveLocalDb();
    expect(a).toBe(b);
  });
});

describe('MemoryLocalDb round-trip', () => {
  let db: MemoryLocalDb;

  beforeEach(() => {
    db = new MemoryLocalDb();
  });

  it('create + insert + query round-trips a row', async () => {
    await db.create('test', { id: 'text primary key', name: 'text not null' });
    await db.insert('test', { id: 'r1', name: 'hello' });
    const rows = await db.query('test');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'r1', name: 'hello' });
  });

  it('update changes a field', async () => {
    await db.create('items', { id: 'text primary key', val: 'text' });
    await db.insert('items', { id: 'i1', val: 'old' });
    await db.update('items', 'i1', { val: 'new' });
    const rows = await db.query('items');
    expect(rows[0]).toMatchObject({ val: 'new' });
  });

  it('delete removes a row', async () => {
    await db.create('items', { id: 'text primary key', val: 'text' });
    await db.insert('items', { id: 'i1', val: 'x' });
    await db.delete('items', 'i1');
    expect(await db.count('items')).toBe(0);
  });

  it('where filter works', async () => {
    await db.create('items', { id: 'text primary key', cat: 'text' });
    await db.insert('items', { id: 'a', cat: 'food' });
    await db.insert('items', { id: 'b', cat: 'place' });
    const food = await db.query('items', { where: { cat: 'food' } });
    expect(food).toHaveLength(1);
    expect(food[0]!.id).toBe('a');
  });

  it('orderBy asc/desc works', async () => {
    await db.create('items', { id: 'text primary key', n: 'integer' });
    await db.insert('items', { id: 'a', n: 3 });
    await db.insert('items', { id: 'b', n: 1 });
    await db.insert('items', { id: 'c', n: 2 });
    const asc = await db.query('items', { orderBy: { n: 'asc' } });
    expect(asc.map((r) => r['n'] as number)).toEqual([1, 2, 3]);
    const desc = await db.query('items', { orderBy: { n: 'desc' } });
    expect(desc.map((r) => r['n'] as number)).toEqual([3, 2, 1]);
  });

  it('limit works', async () => {
    await db.create('items', { id: 'text primary key', n: 'integer' });
    for (let i = 0; i < 5; i++) await db.insert('items', { id: `r${i}`, n: i });
    const rows = await db.query('items', { limit: 2 });
    expect(rows).toHaveLength(2);
  });
});
