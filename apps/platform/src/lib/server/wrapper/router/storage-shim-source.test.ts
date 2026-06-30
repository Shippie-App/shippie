import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { installStorageShim, STORAGE_SHIM_JS } from './storage-shim-source';

/** Minimal Storage with a prototype, so the prototype-patch + `this===ls` guard work. */
class FakeStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

function makeWin() {
  const events: { type: string; key?: string | null; newValue?: string | null }[] = [];
  return {
    Storage: FakeStorage as unknown as { prototype: Record<string, unknown> },
    localStorage: new FakeStorage(),
    indexedDB: new IDBFactory(),
    StorageEvent: class {
      type = 'storage'; key?: string | null; newValue?: string | null;
      constructor(_t: string, init?: { key?: string | null; newValue?: string | null }) {
        this.key = init?.key; this.newValue = init?.newValue;
      }
    },
    Event: class { type: string; constructor(t: string) { this.type = t; } },
    dispatchEvent(e: { type: string; key?: string | null; newValue?: string | null }) { events.push(e); return true; },
    __events: events,
    __shippieShadow: undefined as unknown, // populated by installStorageShim at runtime
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('storage shim', () => {
  let win: ReturnType<typeof makeWin>;
  beforeEach(() => { win = makeWin(); });

  it('installs idempotently and signals ready once', () => {
    installStorageShim(win as never);
    installStorageShim(win as never); // second is a no-op
    expect(win.__shippieShadow).toBeTruthy();
    expect(win.__events.filter((e) => e.type === 'shippie:shadow-ready')).toHaveLength(1);
  });

  it('passes reads/writes through to native localStorage AND tees to the shadow', async () => {
    installStorageShim(win as never);
    win.localStorage.setItem('count', '3');
    expect(win.localStorage.getItem('count')).toBe('3'); // native, synchronous, unchanged
    await tick();
    expect(await (win.__shippieShadow as { exportAll(): Promise<Record<string, unknown>> }).exportAll()).toMatchObject({ count: '3' });
  });

  it('tees removeItem and clear', async () => {
    installStorageShim(win as never);
    const shadow = win.__shippieShadow as { exportAll(): Promise<Record<string, unknown>> };
    win.localStorage.setItem('a', '1'); win.localStorage.setItem('b', '2');
    await tick();
    win.localStorage.removeItem('a');
    await tick();
    expect(await shadow.exportAll()).toEqual({ b: '2' });
    win.localStorage.clear();
    await tick();
    expect(await shadow.exportAll()).toEqual({});
  });

  it('applyRemote updates native localStorage, fires a storage event, and tees', async () => {
    installStorageShim(win as never);
    const shadow = win.__shippieShadow as { applyRemote(k: string, v: string | null): void; exportAll(): Promise<Record<string, unknown>> };
    shadow.applyRemote('synced', 'v');
    expect(win.localStorage.getItem('synced')).toBe('v');
    expect(win.__events.find((e) => e.type === 'storage')?.key).toBe('synced');
    await tick();
    expect(await shadow.exportAll()).toMatchObject({ synced: 'v' });
  });

  it('STORAGE_SHIM_JS wraps the shim and self-invokes with window', () => {
    expect(STORAGE_SHIM_JS).toContain('__shippieShadow');
    expect(STORAGE_SHIM_JS.trimEnd()).toMatch(/\)\(window\);$/);
  });
});
