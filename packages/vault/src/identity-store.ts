/**
 * Device-local persistence of the recovery phrase: one Shippie Vault identity
 * per person on this origin, shared by every app backup under that Vault.
 * IndexedDB in the browser, in-memory fallback for SSR/tests. Mirrors the
 * local-first key persistence used by Drops.
 */
export interface IdentityStorage {
  get(): Promise<string | null>;
  set(mnemonic: string): Promise<void>;
  clear(): Promise<void>;
}

export function memoryStorage(): IdentityStorage {
  let value: string | null = null;
  return {
    async get() {
      return value;
    },
    async set(mnemonic) {
      value = mnemonic;
    },
    async clear() {
      value = null;
    },
  };
}

const DB_NAME = 'shippie-vault';
const STORE = 'kv';
const KEY = 'mnemonic';

export function indexedDbStorage(): IdentityStorage {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }
  return {
    async get() {
      return (await run<string | undefined>('readonly', (s) => s.get(KEY))) ?? null;
    },
    async set(mnemonic) {
      await run('readwrite', (s) => s.put(mnemonic, KEY));
    },
    async clear() {
      await run('readwrite', (s) => s.delete(KEY));
    },
  };
}

/** IndexedDB when available, else in-memory. */
export function defaultStorage(): IdentityStorage {
  return typeof indexedDB !== 'undefined' ? indexedDbStorage() : memoryStorage();
}
