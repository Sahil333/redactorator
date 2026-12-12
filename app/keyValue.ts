// What the app keeps in the browser's IndexedDB, by key: values Chrome can keep only there, such as
// a picked folder's handle. Never anything from a document.

const DATABASE = "redactorator";
const STORE = "handles";

function request<T>(asking: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    asking.onsuccess = () => resolve(asking.result);
    asking.onerror = () => reject(asking.error ?? new Error("IndexedDB failed"));
  });
}

/** Runs `use` on the store, then closes the database, so clearing site data is never held up by it. */
async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await request(opening);
  try {
    return await request(use(database.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    database.close();
  }
}

/** The value kept under `key`, unchecked; undefined when there is none. */
export const kept = (key: string): Promise<unknown> => withStore("readonly", (store) => store.get(key));

/** Keeps `value` under `key`, in place of what was there. */
export const keep = async (key: string, value: unknown): Promise<void> => void (await withStore("readwrite", (store) => store.put(value, key)));

/** Removes whatever is kept under `key`. */
export const forget = async (key: string): Promise<void> => void (await withStore("readwrite", (store) => store.delete(key)));
