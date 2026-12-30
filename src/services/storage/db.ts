import type {
  BookmarkRecord,
  ExplanationRecord,
  LexiconRecord,
  StorageStats,
  StudyMessage,
} from './types.ts';

export const DB_NAME = 'bible-study-editorial-db';
export const DB_VERSION = 2;

export const STORE_EXPLANATIONS = 'explanations';
export const STORE_LEXICON = 'lexicon';
export const STORE_BOOKMARKS = 'bookmarks';
export const STORE_NTBT_BOOKS = 'ntbt_books';

export type StoreName =
  | typeof STORE_EXPLANATIONS
  | typeof STORE_LEXICON
  | typeof STORE_BOOKMARKS
  | typeof STORE_NTBT_BOOKS;

export interface NtbtStoredBookRecord {
  readonly bookId: string;
  readonly compressed: boolean;
  readonly payload: ArrayBuffer | string;
  readonly storedBytes: number;
  readonly savedAt: string;
}

export interface NtbtStorageStats {
  readonly booksCount: number;
  readonly storedBytes: number;
  readonly persisted: boolean | null;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** Runs idempotent IndexedDB schema migrations for a given version upgrade. */
export function runMigrations(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    if (!db.objectStoreNames.contains(STORE_EXPLANATIONS)) {
      const store = db.createObjectStore(STORE_EXPLANATIONS, { keyPath: 'key' });
      store.createIndex('updatedAt', 'updatedAt', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_LEXICON)) {
      const store = db.createObjectStore(STORE_LEXICON, { keyPath: 'key' });
      store.createIndex('ref', 'ref', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
      const store = db.createObjectStore(STORE_BOOKMARKS, { keyPath: 'id' });
      store.createIndex('kind', 'kind', { unique: false });
      store.createIndex('updatedAt', 'updatedAt', { unique: false });
    }
  }
  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains(STORE_NTBT_BOOKS)) {
      db.createObjectStore(STORE_NTBT_BOOKS, { keyPath: 'bookId' });
    }
  }
}

export function openStudyDb(): Promise<IDBDatabase> {
  if (dbPromise !== null) {
    return dbPromise;
  }
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este entorno.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      runMigrations(db, event.oldVersion);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
    };
  });
  return dbPromise;
}

/** Resets cached DB promise (useful for tests). */
export function resetDbConnection(): void {
  dbPromise = null;
}

function txRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('Error en operación de IndexedDB.'));
    };
  });
}

export function explanationKey(sourceOsis: string, targetOsis: string): string {
  return `${sourceOsis}|${targetOsis}|rv1909`;
}

export function passageLexiconKey(refOsis: string): string {
  return `${refOsis}|rv1909`;
}

export function lemmaLexiconKey(strongsOrLemma: string, refOsis: string): string {
  return `word|${strongsOrLemma}|${refOsis}|rv1909`;
}

export async function getExplanation(key: string): Promise<ExplanationRecord | undefined> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_EXPLANATIONS, 'readonly');
  return txRequest(tx.objectStore(STORE_EXPLANATIONS).get(key) as IDBRequest<ExplanationRecord | undefined>);
}

export async function saveExplanation(record: ExplanationRecord): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_EXPLANATIONS, 'readwrite');
  await txRequest(tx.objectStore(STORE_EXPLANATIONS).put(record));
}

export async function updateExplanationThread(
  key: string,
  thread: readonly StudyMessage[],
  contextIncluded?: boolean,
): Promise<void> {
  const existing = await getExplanation(key);
  if (!existing) {
    return;
  }
  await saveExplanation({
    ...existing,
    thread,
    contextIncluded: contextIncluded ?? existing.contextIncluded ?? false,
    updatedAt: new Date().toISOString(),
  });
}

export async function getLexicon(key: string): Promise<LexiconRecord | undefined> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_LEXICON, 'readonly');
  return txRequest(tx.objectStore(STORE_LEXICON).get(key) as IDBRequest<LexiconRecord | undefined>);
}

export async function saveLexicon(record: LexiconRecord): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_LEXICON, 'readwrite');
  await txRequest(tx.objectStore(STORE_LEXICON).put(record));
}

export async function updateLexiconThread(
  key: string,
  thread: readonly StudyMessage[],
): Promise<void> {
  const existing = await getLexicon(key);
  if (!existing) {
    return;
  }
  await saveLexicon({
    ...existing,
    thread,
    updatedAt: new Date().toISOString(),
  });
}

export async function listBookmarks(): Promise<BookmarkRecord[]> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_BOOKMARKS, 'readonly');
  const all = await txRequest(tx.objectStore(STORE_BOOKMARKS).getAll() as IDBRequest<BookmarkRecord[]>);
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveBookmark(record: BookmarkRecord): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  await txRequest(tx.objectStore(STORE_BOOKMARKS).put(record));
}

export async function deleteBookmark(id: string): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  await txRequest(tx.objectStore(STORE_BOOKMARKS).delete(id));
}

/** Clears ONLY cached AI explanations & lexicon entries; user bookmarks are preserved untouched. */
export async function clearAiCache(): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_EXPLANATIONS, STORE_LEXICON], 'readwrite');
  await Promise.all([
    txRequest(tx.objectStore(STORE_EXPLANATIONS).clear()),
    txRequest(tx.objectStore(STORE_LEXICON).clear()),
  ]);
}

export async function getStorageStats(): Promise<StorageStats> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_EXPLANATIONS, STORE_LEXICON, STORE_BOOKMARKS], 'readonly');
  const [explanations, lexicon, bookmarks] = await Promise.all([
    txRequest(tx.objectStore(STORE_EXPLANATIONS).getAll()),
    txRequest(tx.objectStore(STORE_LEXICON).getAll()),
    txRequest(tx.objectStore(STORE_BOOKMARKS).getAll()),
  ]);
  const estimatedBytes = new Blob([
    JSON.stringify(explanations),
    JSON.stringify(lexicon),
    JSON.stringify(bookmarks),
  ]).size;
  return {
    explanationsCount: explanations.length,
    lexiconCount: lexicon.length,
    bookmarksCount: bookmarks.length,
    estimatedBytes,
  };
}

async function compressTextGzip(text: string): Promise<{ compressed: boolean; payload: ArrayBuffer | string; storedBytes: number }> {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const buffer = await new Response(stream).arrayBuffer();
      return { compressed: true, payload: buffer, storedBytes: buffer.byteLength };
    } catch {
      // Fall back to plain UTF-8 string if CompressionStream fails.
    }
  }
  return { compressed: false, payload: text, storedBytes: bytes.byteLength };
}

async function decompressRecord(record: NtbtStoredBookRecord): Promise<string> {
  if (!record.compressed) {
    return typeof record.payload === 'string'
      ? record.payload
      : new TextDecoder().decode(record.payload);
  }
  if (typeof DecompressionStream === 'function' && record.payload instanceof ArrayBuffer) {
    const stream = new Blob([record.payload]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  throw new Error('DecompressionStream no está disponible para leer las notas comprimidas.');
}

/** Requests persistent internal device storage so Android/Chrome will not auto-evict IndexedDB. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Saves one NTBT book's notes JSON compressed in internal IndexedDB storage. */
export async function saveNtbtBookRecord(bookId: string, jsonText: string): Promise<number> {
  const { compressed, payload, storedBytes } = await compressTextGzip(jsonText);
  const db = await openStudyDb();
  const tx = db.transaction(STORE_NTBT_BOOKS, 'readwrite');
  const record: NtbtStoredBookRecord = {
    bookId,
    compressed,
    payload,
    storedBytes,
    savedAt: new Date().toISOString(),
  };
  await txRequest(tx.objectStore(STORE_NTBT_BOOKS).put(record));
  return storedBytes;
}

/** Reads one NTBT book's notes JSON from internal IndexedDB storage, or null if not saved yet. */
export async function getNtbtBookJson(bookId: string): Promise<string | null> {
  try {
    const db = await openStudyDb();
    const tx = db.transaction(STORE_NTBT_BOOKS, 'readonly');
    const record = await txRequest(
      tx.objectStore(STORE_NTBT_BOOKS).get(bookId) as IDBRequest<NtbtStoredBookRecord | undefined>,
    );
    if (!record) {
      return null;
    }
    return await decompressRecord(record);
  } catch {
    return null;
  }
}

export async function listNtbtStoredBookIds(): Promise<Set<string>> {
  try {
    const db = await openStudyDb();
    const tx = db.transaction(STORE_NTBT_BOOKS, 'readonly');
    const keys = await txRequest(tx.objectStore(STORE_NTBT_BOOKS).getAllKeys());
    return new Set(keys.map(String));
  } catch {
    return new Set();
  }
}

export async function getNtbtStorageStats(): Promise<NtbtStorageStats> {
  let persisted: boolean | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
    try {
      persisted = await navigator.storage.persisted();
    } catch {
      persisted = null;
    }
  }
  try {
    const db = await openStudyDb();
    const tx = db.transaction(STORE_NTBT_BOOKS, 'readonly');
    const all = await txRequest(
      tx.objectStore(STORE_NTBT_BOOKS).getAll() as IDBRequest<NtbtStoredBookRecord[]>,
    );
    const storedBytes = all.reduce((sum, item) => sum + (item.storedBytes || 0), 0);
    return {
      booksCount: all.length,
      storedBytes,
      persisted,
    };
  } catch {
    return { booksCount: 0, storedBytes: 0, persisted };
  }
}

/** Deletes ONLY the downloaded NTBT study notes from internal storage; bookmarks and AI cache stay intact. */
export async function clearNtbtStoredBooks(): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction(STORE_NTBT_BOOKS, 'readwrite');
  await txRequest(tx.objectStore(STORE_NTBT_BOOKS).clear());
}
