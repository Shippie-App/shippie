// src/lib/drops/local-keys.ts
/**
 * Device-held custody of a collecting Drop's PRIVATE key. The key is generated
 * in the creator's browser and persisted here so reading responses on the same
 * device "just works". Shippie never receives it. Falls back to an in-memory
 * Map where IndexedDB is unavailable (SSR, tests).
 */
const DB_NAME = 'shippie-drop-keys';
const STORE = 'keys';
const memory = new Map<string, JsonWebKey>();

function hasIdb(): boolean {
  return typeof globalThis !== 'undefined' && typeof (globalThis as any).indexedDB !== 'undefined';
}

export function _resetMemoryStore(): void {
  memory.clear();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDropKey(dropId: string, jwk: JsonWebKey): Promise<void> {
  if (!hasIdb()) {
    memory.set(dropId, jwk);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(jwk, dropId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadDropKey(dropId: string): Promise<JsonWebKey | null> {
  if (!hasIdb()) return memory.get(dropId) ?? null;
  const db = await openDb();
  const result = await new Promise<JsonWebKey | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(dropId);
    req.onsuccess = () => resolve((req.result as JsonWebKey) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function deleteDropKey(dropId: string): Promise<void> {
  if (!hasIdb()) {
    memory.delete(dropId);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(dropId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
