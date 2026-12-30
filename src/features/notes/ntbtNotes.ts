import type { BookId } from '../../core/bible/books.ts';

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
  // Remove script/style blocks completely before parsing.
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

export function loadNtbtBookNotes(
  bookId: BookId,
  signal?: AbortSignal,
): Promise<NtbtBookNotesFile | null> {
  const existing = bookNotesCache.get(bookId);
  if (existing) {
    return existing;
  }
  const base = import.meta.env.BASE_URL || '/';
  const url = `${base}data/notes/ntbt/${encodeURIComponent(bookId)}.json`;
  const promise = fetch(url, signal ? { signal } : undefined)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${String(res.status)}`);
      }
      return (await res.json()) as NtbtBookNotesFile;
    })
    .catch((err: unknown) => {
      // Drop failed fetches from cache so retrying later (e.g. back online) succeeds.
      bookNotesCache.delete(bookId);
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      return null;
    });

  bookNotesCache.set(bookId, promise);
  return promise;
}
