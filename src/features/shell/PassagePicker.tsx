import { useMemo, useState } from 'react';
import { BOOKS, type BookId } from '../../core/bible/books.ts';
import { parsePassageOsisId, type Passage } from '../../core/bible/passage.ts';
import { formatVerseRef } from '../../core/bible/reference-format.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import type { Translation } from '../../translations/translation.ts';
import { BottomSheet } from './BottomSheet.tsx';
import type { RecentPassageItem } from './readingHistory.ts';
import styles from './PassagePicker.module.css';

interface PassagePickerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly current: Passage | null;
  readonly versification: Versification;
  readonly translation?: Translation;
  readonly recents?: readonly RecentPassageItem[];
  readonly initialStep?: 'book' | 'chapter';
  readonly onSelect: (passage: Passage) => void;
}

type Step = 'book' | 'chapter' | 'verse';
type PickerTab = 'OT' | 'NT' | 'search';

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function PassagePicker({
  open,
  onClose,
  current,
  versification,
  translation,
  recents = [],
  initialStep = 'book',
  onSelect,
}: PassagePickerProps) {
  const initialBook: BookId =
    current?.kind === 'verse'
      ? versification.refAt(current.verse).book
      : current?.kind === 'chapter'
        ? current.book
        : 'John';

  const [step, setStep] = useState<Step>(initialStep);
  const [tab, setTab] = useState<PickerTab>('NT');
  const [query, setQuery] = useState('');
  const [textQuery, setTextQuery] = useState('');
  const [pickedBook, setPickedBook] = useState<BookId>(initialBook);
  const [pickedChapter, setPickedChapter] = useState<number>(1);
  const [wasOpen, setWasOpen] = useState(open);

  // Sync active book, testament tab, and requested step whenever the picker opens.
  if (open && !wasOpen) {
    setWasOpen(true);
    setPickedBook(initialBook);
    const activeBookObj = BOOKS.find((b) => b.id === initialBook);
    if (activeBookObj) {
      setTab(activeBookObj.testament === 'OT' ? 'OT' : 'NT');
    }
    setStep(initialStep);
    setQuery('');
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const filteredBooks = useMemo(() => {
    const q = normalizeSearch(query);
    if (q === '') {
      return BOOKS.filter((b) => b.testament === (tab === 'OT' ? 'OT' : 'NT'));
    }
    return BOOKS.filter((b) => {
      const es = esBooks[b.id];
      const hay = normalizeSearch(`${es.name} ${es.abbreviation} ${es.aliases.join(' ')}`);
      return hay.includes(q);
    });
  }, [query, tab]);

  const textSearchResult = useMemo(() => {
    if (!translation || tab !== 'search' || textQuery.trim().length < 2) {
      return null;
    }
    return translation.search(textQuery, 40);
  }, [translation, tab, textQuery]);

  const chapterCount = versification.chapterCountOf(pickedBook);
  const verseCount = versification.verseCountOf(pickedBook, pickedChapter) ?? 0;
  const bookLabel = esBooks[pickedBook].name;

  const handleClose = () => {
    setStep('book');
    setQuery('');
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={
        step === 'book'
          ? 'Ir al pasaje'
          : step === 'chapter'
            ? bookLabel
            : `${bookLabel} ${String(pickedChapter)}`
      }
      subtitle={
        step === 'book'
          ? 'Selecciona libro, capítulo y versículo'
          : step === 'chapter'
            ? 'Elige un capítulo'
            : 'Elige un versículo o abre el capítulo completo'
      }
      expanded={step === 'book'}
    >
      {step === 'book' && (
        <>
          {recents.length > 0 && (
            <div className={styles.recentsWrap}>
              <span className={styles.recentsLabel}>Recientes</span>
              <div className={styles.recentsRow}>
                {recents.map((item) => (
                  <button
                    key={item.osis}
                    type="button"
                    className={styles.recentChip}
                    onClick={() => {
                      const parsed = parsePassageOsisId(item.osis, versification);
                      if (parsed) {
                        onSelect(parsed);
                        handleClose();
                      }
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className={styles.tabs} role="tablist" aria-label="Modo de búsqueda">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'OT'}
              data-active={tab === 'OT'}
              className={styles.tab}
              onClick={() => {
                setTab('OT');
              }}
            >
              AT
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'NT'}
              data-active={tab === 'NT'}
              className={styles.tab}
              onClick={() => {
                setTab('NT');
              }}
            >
              NT
            </button>
            {translation && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'search'}
                data-active={tab === 'search'}
                className={styles.tab}
                onClick={() => {
                  setTab('search');
                }}
              >
                Buscar texto
              </button>
            )}
          </div>

          {tab === 'search' && translation ? (
            <>
              <div className={styles.searchRow}>
                <input
                  type="search"
                  className={styles.searchInput}
                  placeholder={`Buscar palabras en ${translation.manifest.abbreviation} (offline)…`}
                  value={textQuery}
                  onChange={(event) => {
                    setTextQuery(event.target.value);
                  }}
                  aria-label="Buscar texto en toda la Biblia"
                />
              </div>
              {textQuery.trim().length < 2 ? (
                <p className={styles.searchMeta}>
                  Escribe al menos 2 letras (ej. «vanidad», «pastor», «misericordia»). Funciona 100% sin conexión.
                </p>
              ) : textSearchResult && textSearchResult.totalCount === 0 ? (
                <p className={styles.searchMeta}>Sin coincidencias para «{textQuery.trim()}».</p>
              ) : textSearchResult ? (
                <>
                  <p className={styles.searchMeta}>
                    {String(textSearchResult.totalCount)}{' '}
                    {textSearchResult.totalCount === 1 ? 'versículo encontrado' : 'versículos encontrados'}
                    {textSearchResult.totalCount > textSearchResult.verses.length
                      ? ` (mostrando primeros ${String(textSearchResult.verses.length)})`
                      : ''}
                  </p>
                  <div className={styles.searchResults}>
                    {textSearchResult.verses.map((vIdx) => (
                      <button
                        key={vIdx}
                        type="button"
                        className={styles.searchHit}
                        onClick={() => {
                          onSelect({ kind: 'verse', verse: vIdx });
                          handleClose();
                        }}
                      >
                        <span className={styles.hitRef}>
                          {formatVerseRef(versification.refAt(vIdx), esBooks)}
                        </span>
                        <span className={styles.hitText}>{translation.verseText(vIdx)}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <>
              <div className={styles.searchRow}>
                <input
                  type="search"
                  className={styles.searchInput}
                  placeholder="Filtrar libro (ej. Juan, Salmos, Isaías…)"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                  }}
                  aria-label="Buscar libro bíblico"
                />
              </div>

              <div className={styles.bookList}>
                {filteredBooks.map((book) => {
                  const es = esBooks[book.id];
                  return (
                    <button
                      key={book.id}
                      type="button"
                      className={styles.bookBtn}
                      data-selected={pickedBook === book.id}
                      onClick={() => {
                        setPickedBook(book.id);
                        const totalChapters = versification.chapterCountOf(book.id);
                        if (totalChapters === 1) {
                          setPickedChapter(1);
                          setStep('verse');
                        } else {
                          setStep('chapter');
                        }
                      }}
                    >
                      <span>{es.name}</span>
                      <span className={styles.bookAbbr}>{es.abbreviation}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {step === 'chapter' && (
        <>
          <div className={styles.stepHeader}>
            <button
              type="button"
              className={styles.backBtn}
              onClick={() => {
                setStep('book');
              }}
            >
              ← Libros
            </button>
          </div>
          <div className={styles.numberGrid}>
            {Array.from({ length: chapterCount }, (_, index) => index + 1).map((chapter) => (
              <button
                key={chapter}
                type="button"
                className={styles.numberBtn}
                onClick={() => {
                  setPickedChapter(chapter);
                  setStep('verse');
                }}
              >
                {chapter}
              </button>
            ))}
          </div>
        </>
      )}

      {step === 'verse' && (
        <>
          <div className={styles.stepHeader}>
            <button
              type="button"
              className={styles.backBtn}
              onClick={() => {
                setStep(chapterCount === 1 ? 'book' : 'chapter');
              }}
            >
              ← {chapterCount === 1 ? 'Libros' : 'Capítulos'}
            </button>
            <button
              type="button"
              className={styles.wholeChapterBtn}
              onClick={() => {
                onSelect({ kind: 'chapter', book: pickedBook, chapter: pickedChapter });
                handleClose();
              }}
            >
              Capítulo {pickedChapter} completo
            </button>
          </div>
          <div className={styles.numberGrid}>
            {Array.from({ length: verseCount }, (_, index) => index + 1).map((verse) => (
              <button
                key={verse}
                type="button"
                className={styles.numberBtn}
                onClick={() => {
                  const idx = versification.indexOf({
                    book: pickedBook,
                    chapter: pickedChapter,
                    verse,
                  });
                  if (idx !== undefined) {
                    onSelect({ kind: 'verse', verse: idx });
                    handleClose();
                  }
                }}
              >
                {verse}
              </button>
            ))}
          </div>
        </>
      )}
    </BottomSheet>
  );
}
