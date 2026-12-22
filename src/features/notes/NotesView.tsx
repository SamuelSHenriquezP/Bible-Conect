import { useEffect, useMemo, useRef, useState } from 'react';
import {
  exportBookmarksJson,
  exportBookmarksMarkdown,
  parseImportedBookmarksJson,
  parseImportedBookmarksMarkdown,
} from '../../services/storage/backup.ts';
import { deleteBookmark, listBookmarks, saveBookmark } from '../../services/storage/db.ts';
import type { BookmarkKind, BookmarkRecord } from '../../services/storage/types.ts';
import styles from './NotesView.module.css';

type FilterKind = 'all' | BookmarkKind;

const KIND_LABELS: Readonly<Record<BookmarkKind, string>> = {
  connection: 'Conexión',
  hebrew: 'Hebreo',
  greek: 'Griego',
};

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

interface NotesViewProps {
  readonly currentRefOsis?: string;
  readonly currentRefLabel?: string;
  readonly currentVerseText?: string;
  readonly onOpenRef?: (refOsis: string, targetSection: 'conexiones' | 'original') => void;
}

export function NotesView({
  currentRefOsis,
  currentRefLabel,
  currentVerseText,
  onOpenRef,
}: NotesViewProps = {}) {
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [filter, setFilter] = useState<FilterKind>('all');
  const [query, setQuery] = useState('');
  const [expandedThreadId, setExpandedThreadId] = useState<string | null>(null);
  const [showBackup, setShowBackup] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void listBookmarks()
      .then(setBookmarks)
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookmarks.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) {
        return false;
      }
      if (!q) {
        return true;
      }
      const hay = `${item.title} ${item.summary} ${item.note} ${item.ref} ${item.strongs ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [bookmarks, filter, query]);

  const handleNoteChange = (item: BookmarkRecord, nextNote: string) => {
    const updated: BookmarkRecord = {
      ...item,
      note: nextNote,
      updatedAt: new Date().toISOString(),
    };
    setBookmarks((prev) => prev.map((b) => (b.id === item.id ? updated : b)));
    void saveBookmark(updated).catch(() => undefined);
  };

  const handleDelete = (id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    void deleteBookmark(id).catch(() => undefined);
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported =
        file.name.toLowerCase().endsWith('.md') || file.name.toLowerCase().endsWith('.markdown')
          ? parseImportedBookmarksMarkdown(text)
          : parseImportedBookmarksJson(text);

      for (const rec of imported) {
        await saveBookmark(rec);
      }
      const refreshed = await listBookmarks();
      setBookmarks(refreshed);
      setStatusMsg(`Se importaron ${String(imported.length)} entradas correctamente.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
    }
  };

  const handleCreateQuickNote = async () => {
    const now = new Date().toISOString();
    const id = `note:${String(Date.now())}`;
    const newRecord: BookmarkRecord = {
      id,
      kind: 'connection',
      title: currentRefLabel ? `Nota · ${currentRefLabel}` : 'Nota de estudio',
      ref: currentRefOsis ?? '',
      summary: currentVerseText ?? '',
      note: '',
      thread: [],
      createdAt: now,
      updatedAt: now,
    };
    await saveBookmark(newRecord);
    setFilter('all');
    setBookmarks((prev) => [newRecord, ...prev]);
    setStatusMsg(currentRefLabel ? `Nota creada para ${currentRefLabel}.` : 'Nueva nota creada.');
  };

  return (
    <section className={styles.container} aria-label="Notas y Glosario">
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Notas y Glosario</h1>
          <span className={styles.kindTag}>{String(bookmarks.length)} guardadas</span>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              void handleCreateQuickNote();
            }}
          >
            + Nota {currentRefLabel ? `(${currentRefLabel})` : ''}
          </button>
          <button
            type="button"
            className={styles.smallBtn}
            onClick={() => {
              setShowBackup((prev) => !prev);
            }}
          >
            Respaldo {showBackup ? '▴' : '▾'}
          </button>
        </div>
      </div>

      {showBackup && (
        <div className={styles.backupRow}>
          <button
            type="button"
            className={styles.smallBtn}
            onClick={() => {
              downloadFile(
                `notas-biblia-${new Date().toISOString().slice(0, 10)}.json`,
                exportBookmarksJson(bookmarks),
                'application/json;charset=utf-8',
              );
            }}
          >
            Exportar JSON
          </button>
          <button
            type="button"
            className={styles.smallBtn}
            onClick={() => {
              downloadFile(
                `notas-biblia-${new Date().toISOString().slice(0, 10)}.md`,
                exportBookmarksMarkdown(bookmarks),
                'text/markdown;charset=utf-8',
              );
            }}
          >
            Exportar Markdown
          </button>
          <button
            type="button"
            className={styles.smallBtn}
            onClick={() => {
              fileInputRef.current?.click();
            }}
          >
            Importar (JSON / MD)
          </button>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.md,.markdown,application/json,text/markdown"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleImportFile(file);
            event.target.value = '';
          }
        }}
      />

      {statusMsg && (
        <p className={styles.statusMsg} role="status">
          {statusMsg}
        </p>
      )}

      <input
        type="search"
        className={styles.searchInput}
        placeholder="Buscar en tus notas, referencias o palabras…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        aria-label="Buscar en notas y glosario"
      />

      <div className={styles.filterRow} role="tablist" aria-label="Filtrar notas">
        {(
          [
            ['all', 'Todo'],
            ['hebrew', 'Hebreo'],
            ['greek', 'Griego'],
            ['connection', 'Conexiones'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            data-active={filter === id}
            className={styles.filterChip}
            onClick={() => {
              setFilter(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className={styles.empty}>
          Aún no hay entradas en esta vista. Guarda cualquier conexión explicada o palabra en hebreo/griego usando «Guardar en notas».
        </p>
      ) : (
        <div className={styles.list}>
          {filtered.map((item) => {
            const showThread = expandedThreadId === item.id;
            return (
              <article key={item.id} className={styles.entry}>
                <div className={styles.entryTop}>
                  <h2 className={styles.entryTitle}>{item.title}</h2>
                  <span className={styles.kindTag}>{KIND_LABELS[item.kind]}</span>
                </div>
                {item.summary && <p className={styles.entrySummary}>{item.summary}</p>}

                {onOpenRef && item.ref && (
                  <div className={styles.jumpLinks}>
                    <button
                      type="button"
                      className={styles.linkBtn}
                      onClick={() => {
                        onOpenRef(item.ref, 'conexiones');
                      }}
                    >
                      Abrir en Conexiones →
                    </button>
                    <button
                      type="button"
                      className={styles.linkBtn}
                      onClick={() => {
                        onOpenRef(item.ref, 'original');
                      }}
                    >
                      Ver en Original →
                    </button>
                  </div>
                )}

                <textarea
                  className={styles.noteTextarea}
                  placeholder="Añade una nota personal…"
                  value={item.note}
                  onChange={(event) => {
                    handleNoteChange(item, event.target.value);
                  }}
                  aria-label={`Nota personal para ${item.title}`}
                />

                <div className={styles.entryFooter}>
                  <span>
                    {item.thread.length > 0 && (
                      <button
                        type="button"
                        className={styles.linkBtn}
                        onClick={() => {
                          setExpandedThreadId(showThread ? null : item.id);
                        }}
                      >
                        {showThread
                          ? 'Ocultar hilo de estudio'
                          : `Ver hilo de estudio (${String(item.thread.length)})`}
                      </button>
                    )}
                  </span>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => {
                      handleDelete(item.id);
                    }}
                  >
                    Eliminar
                  </button>
                </div>

                {showThread && item.thread.length > 0 && (
                  <div className={styles.threadPreview}>
                    {item.thread.map((msg) => (
                      <div key={msg.id}>
                        <strong>{msg.role === 'user' ? 'Tú: ' : 'Compañero: '}</strong>
                        {msg.text}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
