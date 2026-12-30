import { BOOKS, type BookId } from '../../core/bible/books.ts';
import {
  getNtbtBookJson,
  listNtbtStoredBookIds,
  requestPersistentStorage,
  saveNtbtBookRecord,
} from '../../services/storage/db.ts';

export interface NtbtVerseNoteEntry {
  readonly titulo?: string;
  readonly subtitulo?: string;
  readonly nota: string;
}

export interface NtbtBookNotesFile {
  readonly bookId: string;
  readonly name: string;
  readonly edition: string;
  readonly attribution: string;
  readonly intro?: string;
  readonly verses: Readonly<Record<string, NtbtVerseNoteEntry>>;
}

export interface NtbtDownloadProgress {
  readonly completed: number;
  readonly total: number;
  readonly currentBookId: BookId;
  readonly storedBytes: number;
  readonly persisted: boolean;
}

const ALLOWED_TAGS = new Set([
  'h2',
  'h3',
  'p',
  'ul',
  'li',
  'em',
  'i',
  'strong',
  'bdi',
  'span',
]);

const ALLOWED_DIRS = new Set(['ltr', 'rtl', 'auto']);
const SAFE_LANG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

/**
 * Strips every tag and attribute outside the small editorial allowlist used by NTBT study notes.
 * Runs in both browser and happy-dom without external dependencies.
 */
export function sanitizeNtbtHtml(rawHtml: string): string {
  if (!rawHtml) {
    return '';
  }
  const withoutDangerousBlocks = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  return withoutDangerousBlocks.replace(
    /<(\/?)([a-zA-Z0-9]+)([^>]*)>/g,
    (_full, closing: string, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        return '';
      }
      if (closing === '/') {
        return `</${tag}>`;
      }
      const keptAttrs: string[] = [];
      const attrRegex = /\b(lang|dir)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
      let match = attrRegex.exec(rawAttrs);
      while (match !== null) {
        const name = (match[1] ?? '').toLowerCase();
        const value = (match[2] ?? match[3] ?? '').trim();
        if (name === 'dir' && ALLOWED_DIRS.has(value.toLowerCase())) {
          keptAttrs.push(`dir="${value.toLowerCase()}"`);
        } else if (name === 'lang' && SAFE_LANG_RE.test(value)) {
          keptAttrs.push(`lang="${value}"`);
        }
        match = attrRegex.exec(rawAttrs);
      }
      return keptAttrs.length > 0 ? `<${tag} ${keptAttrs.join(' ')}>` : `<${tag}>`;
    },
  );
}

const bookNotesCache = new Map<BookId, Promise<NtbtBookNotesFile | null>>();

export function clearNtbtNotesCache(): void {
  bookNotesCache.clear();
}

function ntbtBookUrl(bookId: BookId): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}data/notes/ntbt/${encodeURIComponent(bookId)}.json`;
}

/**
 * Loads one NTBT book's study notes:
 * 1. In-memory cache (instant)
 * 2. Internal device storage (IndexedDB, compressed gzip, 100% offline)
 * 3. Network fetch -> automatically persisted into IndexedDB for future offline reads.
 */
export function loadNtbtBookNotes(
  bookId: BookId,
  signal?: AbortSignal,
): Promise<NtbtBookNotesFile | null> {
  const existing = bookNotesCache.get(bookId);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<NtbtBookNotesFile | null> => {
    const storedJson = await getNtbtBookJson(bookId);
    if (storedJson !== null) {
      return JSON.parse(storedJson) as NtbtBookNotesFile;
    }

    const res = await fetch(ntbtBookUrl(bookId), signal ? { signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${String(res.status)}`);
    }
    const rawText = await res.text();
    // Persist compressed in internal storage in the background (never blocks rendering).
    void saveNtbtBookRecord(bookId, rawText).catch(() => undefined);
    return JSON.parse(rawText) as NtbtBookNotesFile;
  })().catch((err: unknown) => {
    bookNotesCache.delete(bookId);
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    return null;
  });

  bookNotesCache.set(bookId, promise);
  return promise;
}

/**
 * Downloads every missing NTBT study-notes book and stores it compressed in internal IndexedDB
 * storage, requesting persistent storage from the browser/OS so Android will not auto-evict it.
 */
export async function downloadAllNtbtBooks({
  onProgress,
  signal,
}: {
  readonly onProgress?: (progress: NtbtDownloadProgress) => void;
  readonly signal?: AbortSignal;
} = {}): Promise<{ completed: number; total: number; storedBytes: number; persisted: boolean }> {
  const persisted = await requestPersistentStorage();
  const alreadyStored = await listNtbtStoredBookIds();
  const total = BOOKS.length;
  let completed = alreadyStored.size;
  let storedBytes = 0;

  const missing = BOOKS.filter((book) => !alreadyStored.has(book.id));
  const CONCURRENCY = 3;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < missing.length) {
      if (signal?.aborted) {
        return;
      }
      const book = missing[cursor];
      cursor += 1;
      if (!book) {
        return;
      }
      const res = await fetch(ntbtBookUrl(book.id), signal ? { signal } : undefined);
      if (!res.ok) {
        throw new Error(`No se pudo descargar ${book.id} (HTTP ${String(res.status)}).`);
      }
      const rawText = await res.text();
      const bytes = await saveNtbtBookRecord(book.id, rawText);
      storedBytes += bytes;
      completed += 1;
      onProgress?.({
        completed,
        total,
        currentBookId: book.id,
        storedBytes,
        persisted,
      });
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker());
  await Promise.all(workers);

  return { completed, total, storedBytes, persisted };
}
