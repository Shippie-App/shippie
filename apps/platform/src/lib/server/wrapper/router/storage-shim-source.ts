/**
 * Storage shim — served at /__shippie/storage-shim.js, injected into every
 * maker app's <head> BEFORE its own scripts.
 *
 * Wrap-don't-replace: native localStorage stays the synchronous source of
 * truth (reads/writes pass straight through); every mutation is teed
 * best-effort to a per-origin IndexedDB shadow ("shippie-shadow") that
 * sync/backup read. Exposes `window.__shippieShadow` with `applyRemote()`
 * (inbound writes for sealed-sync) and `exportAll()` (backup).
 *
 * Authored as a single self-contained function so it is node-testable
 * (pass a fake `win`) AND servable via `installStorageShim.toString()` —
 * one source of truth, no DOM-env dependency, no string/impl drift. It must
 * reference only its `win` arg + standard built-ins (no module-scope refs),
 * so `.toString()` yields runnable browser code.
 */
type ShimWindow = {
  Storage?: { prototype: Record<string, unknown> };
  localStorage?: {
    length: number;
    key(i: number): string | null;
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
    clear(): void;
  };
  indexedDB?: IDBFactory;
  StorageEvent?: new (type: string, init?: { key?: string | null; newValue?: string | null }) => unknown;
  Event?: new (type: string) => unknown;
  dispatchEvent?: (event: unknown) => boolean;
  __shippieShadow?: unknown;
};

export function installStorageShim(win: ShimWindow): void {
  if (win.__shippieShadow) return;
  var proto = win.Storage && win.Storage.prototype;
  var ls = win.localStorage;
  var idb = win.indexedDB;
  if (!proto || !ls || !idb) return;
  var DB = 'shippie-shadow';
  var STORE = 'kv';
  var dbp: Promise<IDBDatabase> | null = null;
  function open(): Promise<IDBDatabase> {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = idb!.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tee(op: string, key?: string, value?: string): void {
    open().then(function (db) {
      var st = db.transaction(STORE, 'readwrite').objectStore(STORE);
      if (op === 'set') st.put(value, key as string);
      else if (op === 'del') st['delete'](key as string);
      else if (op === 'clear') st.clear();
    })['catch'](function () { /* best-effort; never break the app */ });
  }
  var origSet = proto.setItem as (k: string, v: string) => void;
  var origRemove = proto.removeItem as (k: string) => void;
  var origClear = proto.clear as () => void;
  proto.setItem = function (this: unknown, k: string, v: string) {
    origSet.call(this, k, v);
    if (this === ls) tee('set', k, String(v));
  };
  proto.removeItem = function (this: unknown, k: string) {
    origRemove.call(this, k);
    if (this === ls) tee('del', k);
  };
  proto.clear = function (this: unknown) {
    origClear.call(this);
    if (this === ls) tee('clear');
  };
  // Backfill any keys the app wrote before the shim installed.
  try {
    for (var i = 0; i < ls.length; i++) {
      var k0 = ls.key(i);
      if (k0 != null) tee('set', k0, ls.getItem(k0) as string);
    }
  } catch (e) { /* ignore */ }
  win.__shippieShadow = {
    db: DB,
    applyRemote: function (key: string, value: string | null) {
      if (value === null) origRemove.call(ls, key);
      else origSet.call(ls, key, String(value));
      tee(value === null ? 'del' : 'set', key, value === null ? undefined : String(value));
      try {
        if (win.dispatchEvent && win.StorageEvent) {
          win.dispatchEvent(new win.StorageEvent('storage', { key: key, newValue: value }));
        }
      } catch (e) { /* ignore */ }
    },
    exportAll: function (): Promise<Record<string, unknown>> {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          var out: Record<string, unknown> = {};
          var cur = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
          cur.onsuccess = function () {
            var c = cur.result;
            if (c) { out[String(c.key)] = c.value; c.continue(); }
            else res(out);
          };
          cur.onerror = function () { rej(cur.error); };
        });
      });
    },
  };
  try {
    if (win.dispatchEvent && win.Event) win.dispatchEvent(new win.Event('shippie:shadow-ready'));
  } catch (e) { /* ignore */ }
}

/** The served script: the shim's own source, self-invoked with the real window. */
export const STORAGE_SHIM_JS = `(${installStorageShim.toString()})(window);`;
