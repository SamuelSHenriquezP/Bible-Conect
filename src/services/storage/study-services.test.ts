import { describe, expect, it } from 'vitest';
import { MAX_HISTORY_MESSAGES, trimHistoryForApi } from '../ai/prompts.ts';
import {
  exportBookmarksJson,
  exportBookmarksMarkdown,
  parseImportedBookmarksJson,
  parseImportedBookmarksMarkdown,
} from './backup.ts';
import {
  runMigrations,
  STORE_BOOKMARKS,
  STORE_EXPLANATIONS,
  STORE_LEXICON,
  STORE_NTBT_BOOKS,
} from './db.ts';
import type { BookmarkRecord, StudyMessage } from './types.ts';

describe('history sliding window (trimHistoryForApi)', () => {
  it('retains only the last 8 messages when history exceeds the window', () => {
    const messages: StudyMessage[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `m-${String(idx + 1)}`,
      role: idx % 2 === 0 ? 'user' : 'assistant',
      text: `Mensaje ${String(idx + 1)}`,
      createdAt: '2026-12-22T00:00:00.000Z',
    }));

    const trimmed = trimHistoryForApi(messages);
    expect(trimmed).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(trimmed[0]?.id).toBe('m-5');
    expect(trimmed[trimmed.length - 1]?.id).toBe('m-12');
  });
});

describe('IndexedDB schema migrations (runMigrations)', () => {
  it('creates explanations, lexicon, and bookmarks stores idempotently on v0 -> v1', () => {
    const createdStores = new Map<string, string[]>();
    const fakeDb = {
      objectStoreNames: {
        contains: (name: string) => createdStores.has(name),
      },
      createObjectStore: (name: string) => {
        const indexes: string[] = [];
        createdStores.set(name, indexes);
        return {
          createIndex: (idxName: string) => {
            indexes.push(idxName);
          },
        };
      },
    } as unknown as IDBDatabase;

    runMigrations(fakeDb, 0);
    expect(createdStores.has(STORE_EXPLANATIONS)).toBe(true);
    expect(createdStores.has(STORE_LEXICON)).toBe(true);
    expect(createdStores.has(STORE_BOOKMARKS)).toBe(true);
    expect(createdStores.has(STORE_NTBT_BOOKS)).toBe(true);

    // Calling again on v2 does not recreate or throw.
    expect(() => {
      runMigrations(fakeDb, 2);
    }).not.toThrow();
  });
});

describe('JSON and Markdown backup export/import round-trip', () => {
  const sampleBookmarks: BookmarkRecord[] = [
    {
      id: 'conn:John.19.30|Ps.22.31|rv1909',
      kind: 'connection',
      title: 'Juan 19:30 ↔ Salmo 22:31',
      ref: 'John.19.30',
      targetRef: 'Ps.22.31',
      summary: 'Eco temático de obra consumada ante Dios.',
      note: 'Revisar el Salmo 22 completo en la próxima lectura.',
      thread: [
        {
          id: 't1',
          role: 'user',
          text: 'Explícamelo más simple.',
          preset: 'simple',
          createdAt: '2026-12-22T10:00:00.000Z',
        },
        {
          id: 't2',
          role: 'assistant',
          text: 'Ambos pasajes cierran con la declaración de una obra cumplida.',
          preset: 'simple',
          createdAt: '2026-12-22T10:00:05.000Z',
        },
      ],
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:01:00.000Z',
    },
    {
      id: 'word:H1254|Gen.1.1|rv1909',
      kind: 'hebrew',
      title: 'בָּרָא (bara) — Génesis 1:1',
      ref: 'Gen.1.1',
      strongs: 'H1254',
      lemma: 'בָּרָא',
      summary: 'Verbo usado exclusivamente con Dios como sujeto en el AT.',
      note: 'Comparar con Isaías 45:7.',
      thread: [],
      createdAt: '2026-12-22T10:02:00.000Z',
      updatedAt: '2026-12-22T10:02:00.000Z',
    },
  ];

  it('round-trips bookmarks through JSON cleanly', () => {
    const json = exportBookmarksJson(sampleBookmarks);
    const parsed = parseImportedBookmarksJson(json);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.id).toBe(sampleBookmarks[0]?.id);
    expect(parsed[0]?.note).toBe(sampleBookmarks[0]?.note);
    expect(parsed[0]?.thread).toHaveLength(2);
    expect(parsed[1]?.kind).toBe('hebrew');
    expect(parsed[1]?.strongs).toBe('H1254');
  });

  it('round-trips bookmarks, personal notes, and threads through Markdown cleanly', () => {
    const md = exportBookmarksMarkdown(sampleBookmarks);
    const parsed = parseImportedBookmarksMarkdown(md);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.id).toBe(sampleBookmarks[0]?.id);
    expect(parsed[0]?.kind).toBe('connection');
    expect(parsed[0]?.note).toBe(sampleBookmarks[0]?.note);
    expect(parsed[0]?.thread).toHaveLength(2);
    expect(parsed[1]?.kind).toBe('hebrew');
    expect(parsed[1]?.strongs).toBe('H1254');
  });
});
