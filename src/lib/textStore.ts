/**
 * Browser-side cache of fetched book texts (IndexedDB).
 *
 * Opening a volume fetches ~1MB of plain text; the in-memory caches only cover
 * one session, so a reload used to pay for the download again. This keeps the
 * texts on the device so a reopened volume is instant offline too.
 *
 * Every call degrades to a no-op when IndexedDB is unavailable (private modes,
 * quota errors, server-side imports), so the reader simply fetches as before.
 */

const DB_NAME = 'bibliotheca-texts';
const STORE = 'volumes';
const DB_VERSION = 1;
/** Refetch volumes older than this — Gutenberg texts do get corrected. */
const TTL_MS = 1000 * 60 * 60 * 24 * 30;
/** Keep the cache sane: only store reasonably-sized plain texts. */
const MAX_BYTES = 4 * 1024 * 1024;

interface CachedText {
  id: number;
  text: string;
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  return dbPromise;
}

function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE, mode);
        } catch {
          resolve(null);
          return;
        }
        let request: IDBRequest<T>;
        try {
          request = fn(tx.objectStore(STORE));
        } catch {
          resolve(null);
          return;
        }
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      })
  );
}

/** Returns a previously stored volume text, or null when absent/expired. */
export async function readCachedText(id: number): Promise<string | null> {
  const record = await withStore<CachedText | undefined>('readonly', (store) => store.get(id));
  if (!record || typeof record.text !== 'string' || record.text.length === 0) return null;
  if (Date.now() - record.savedAt > TTL_MS) {
    void withStore('readwrite', (store) => store.delete(id));
    return null;
  }
  return record.text;
}

/** Stores a volume text for later sessions. Never throws. */
export async function writeCachedText(id: number, text: string): Promise<void> {
  if (!text || text.length > MAX_BYTES) return;
  try {
    await withStore('readwrite', (store) =>
      store.put({ id, text, savedAt: Date.now() } satisfies CachedText)
    );
  } catch {
    // Quota exceeded / storage disabled — the reader still works.
  }
}

/** Drops every stored volume (used when the cache format changes). */
export async function clearCachedTexts(): Promise<void> {
  await withStore('readwrite', (store) => store.clear());
}
